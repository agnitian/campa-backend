const { User } = require('../models/User');
const { Vehicle } = require('../models/Vehicle');
const { signToken } = require('../utils/jwt');

// Indian mobile: 10 digits starting with 6-9
const PHONE_REGEX = /^[6-9]\d{9}$/;

// Sync Vehicle.assignedDriver to match the delivery user's vehicleId (plate).
// - Clears assignedDriver from any other vehicle previously linked to this user.
// - Sets assignedDriver on the vehicle matching the new plate (case-insensitive).
// Returns the canonical plate string (uppercased) or null when unassigned.
async function syncVehicleAssignment(user, rawPlate) {
  if (!user || user.role !== 'delivery') return rawPlate || null;
  const plate = rawPlate ? String(rawPlate).toUpperCase().trim() : '';
  // Clear previous assignments for this user (except the new one)
  await Vehicle.updateMany(
    { assignedDriver: user._id, ...(plate ? { plate: { $ne: plate } } : {}) },
    { $set: { assignedDriver: null } }
  );
  if (!plate) return null;
  const vehicle = await Vehicle.findOne({ plate });
  if (!vehicle) return plate; // keep the plate string even if vehicle not found
  if (String(vehicle.assignedDriver || '') !== String(user._id)) {
    vehicle.assignedDriver = user._id;
    await vehicle.save();
  }
  return vehicle.plate;
}

// ~250KB cap for stored avatar (data: URL or remote URL)
const AVATAR_MAX_LENGTH = 350_000;
function validateAvatarUrl(value) {
  if (value == null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, message: 'Avatar must be a URL string' };
  if (value.length > AVATAR_MAX_LENGTH) return { ok: false, message: 'Avatar image is too large (max ~250KB)' };
  if (!/^(https?:\/\/|data:image\/)/i.test(value)) {
    return { ok: false, message: 'Avatar must be an http(s) URL or a data:image/* URL' };
  }
  return { ok: true, value };
}

/** POST /api/auth/admin/login  { email, password } */
exports.adminLogin = async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required' });
  }

  const user = await User.findOne({ email: String(email).toLowerCase().trim(), role: 'admin' });
  if (!user || !user.active) {
    return res.status(401).json({ message: 'Invalid credentials' });
  }

  const ok = await user.verifyPassword(password);
  if (!ok) return res.status(401).json({ message: 'Invalid credentials' });

  const token = signToken(user);
  return res.json({ token, user: user.toSafeJSON() });
};

/** POST /api/auth/pin/login  { pin, role? } */
exports.pinLogin = async (req, res) => {
  const { pin, role } = req.body || {};
  if (!pin || !/^\d{6}$/.test(String(pin))) {
    return res.status(400).json({ message: 'A 6-digit PIN is required' });
  }

  const allowedRoles = ['delivery', 'counter'];
  const roleFilter = allowedRoles.includes(role) ? [role] : allowedRoles;

  // bcrypt hashes can't be queried — fetch candidates and compare
  const candidates = await User.find({ role: { $in: roleFilter }, active: true });

  let matched = null;
  for (const candidate of candidates) {
    // eslint-disable-next-line no-await-in-loop
    if (await candidate.verifyPin(String(pin))) {
      matched = candidate;
      break;
    }
  }

  if (!matched) return res.status(401).json({ message: 'Invalid PIN' });

  const token = signToken(matched);
  return res.json({ token, user: matched.toSafeJSON() });
};

/** GET /api/auth/me — returns the authenticated user */
exports.me = async (req, res) => {
  return res.json({ user: req.user.toSafeJSON() });
};

/** POST /api/auth/change-password  { currentPassword, newPassword }  (admin self-service) */
exports.changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ message: 'Current and new password are required' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Only admins can change a password' });
  }
  if (String(newPassword).length < 8) {
    return res.status(400).json({ message: 'New password must be at least 8 characters' });
  }
  if (currentPassword === newPassword) {
    return res.status(400).json({ message: 'New password must be different' });
  }

  const ok = await req.user.verifyPassword(currentPassword);
  if (!ok) return res.status(401).json({ message: 'Current password is incorrect' });

  req.user.passwordHash = await User.hashPassword(newPassword);
  await req.user.save();
  return res.json({ message: 'Password updated' });
};

/** POST /api/auth/admin/reset-pin  { userId, newPin }
 *  Admin override — reset a counter/delivery user's PIN without knowing the old one.
 */
exports.adminResetPin = async (req, res) => {
  const { userId, newPin } = req.body || {};
  if (!userId || !newPin) {
    return res.status(400).json({ message: 'userId and newPin are required' });
  }
  if (!/^\d{6}$/.test(String(newPin))) {
    return res.status(400).json({ message: 'PIN must be exactly 6 digits' });
  }

  const target = await User.findById(userId);
  if (!target) return res.status(404).json({ message: 'User not found' });
  if (!['counter', 'delivery'].includes(target.role)) {
    return res.status(400).json({ message: 'Target user does not use a PIN' });
  }

  target.pinHash = await User.hashPin(String(newPin));
  await target.save();
  return res.json({ message: 'PIN reset', user: target.toSafeJSON() });
};

/** GET /api/auth/admin/pin-users — list counter & delivery users (no PIN exposed) */
exports.listPinUsers = async (req, res) => {
  const users = await User.find({ role: { $in: ['counter', 'delivery'] } }).sort({ role: 1, name: 1 });
  return res.json({ users: users.map((u) => ({ ...u.toSafeJSON(), active: u.active })) });
};

/** GET /api/auth/admin/staff — list all staff (admin/counter/delivery) */
exports.listStaff = async (req, res) => {
  const users = await User.find({}).sort({ role: 1, name: 1 });
  return res.json({
    users: users.map((u) => ({
      ...u.toSafeJSON(),
      active: u.active,
      createdAt: u.createdAt,
    })),
  });
};

/** POST /api/auth/admin/staff  { name, role, phone, pin?, vehicleId? }
 *  Creates a counter or delivery user. Admin accounts are not created here.
 */
exports.createStaff = async (req, res) => {
  const { name, role, phone, pin, vehicleId, avatarUrl } = req.body || {};
  if (!name || !role) {
    return res.status(400).json({ message: 'Name and role are required' });
  }
  if (!['counter', 'delivery'].includes(role)) {
    return res.status(400).json({ message: 'Role must be counter or delivery' });
  }
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  if (!PHONE_REGEX.test(cleanPhone)) {
    return res.status(400).json({ message: 'Phone must be a 10-digit Indian mobile (starting 6–9)' });
  }
  if (!pin || !/^\d{6}$/.test(String(pin))) {
    return res.status(400).json({ message: 'A 6-digit PIN is required' });
  }
  const avatarCheck = validateAvatarUrl(avatarUrl);
  if (!avatarCheck.ok) return res.status(400).json({ message: avatarCheck.message });

  // Phone must be unique across all users
  const phoneTaken = await User.findOne({ phone: cleanPhone });
  if (phoneTaken) {
    return res.status(409).json({ message: 'This phone number is already registered' });
  }

  // Reject duplicate PIN within the same role to keep PIN-only login unambiguous
  const candidates = await User.find({ role, active: true });
  for (const candidate of candidates) {
    // eslint-disable-next-line no-await-in-loop
    if (await candidate.verifyPin(String(pin))) {
      return res.status(409).json({ message: 'Another active user already uses this PIN' });
    }
  }

  const user = await User.create({
    name: String(name).trim(),
    role,
    phone: cleanPhone,
    pinHash: await User.hashPin(String(pin)),
    vehicleId: vehicleId ? String(vehicleId).trim() : null,
    avatarUrl: avatarCheck.value,
    active: true,
  });

  if (role === 'delivery') {
    const synced = await syncVehicleAssignment(user, user.vehicleId);
    if (synced !== user.vehicleId) {
      user.vehicleId = synced;
      await user.save();
    }
  }

  return res.status(201).json({ user: { ...user.toSafeJSON(), active: user.active } });
};

/** PATCH /api/auth/admin/staff/:id  { name?, phone?, vehicleId?, active? } */
exports.updateStaff = async (req, res) => {
  const { id } = req.params;
  const { name, phone, vehicleId, active, avatarUrl } = req.body || {};

  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  if (!['counter', 'delivery'].includes(user.role)) {
    return res.status(400).json({ message: 'Only counter/delivery users can be edited here' });
  }

  if (typeof name === 'string' && name.trim()) user.name = name.trim();
  if (typeof phone === 'string') {
    const cleanPhone = phone.replace(/\D/g, '');
    if (!PHONE_REGEX.test(cleanPhone)) {
      return res.status(400).json({ message: 'Phone must be a 10-digit Indian mobile (starting 6–9)' });
    }
    if (cleanPhone !== user.phone) {
      const taken = await User.findOne({ phone: cleanPhone, _id: { $ne: user._id } });
      if (taken) return res.status(409).json({ message: 'This phone number is already registered' });
    }
    user.phone = cleanPhone;
  }
  if (typeof vehicleId === 'string') user.vehicleId = vehicleId.trim() || null;
  if (avatarUrl !== undefined) {
    const avatarCheck = validateAvatarUrl(avatarUrl);
    if (!avatarCheck.ok) return res.status(400).json({ message: avatarCheck.message });
    user.avatarUrl = avatarCheck.value;
  }
  if (typeof active === 'boolean') user.active = active;

  await user.save();

  if (user.role === 'delivery' && typeof vehicleId === 'string') {
    const synced = await syncVehicleAssignment(user, user.vehicleId);
    if (synced !== user.vehicleId) {
      user.vehicleId = synced;
      await user.save();
    }
  }

  return res.json({ user: { ...user.toSafeJSON(), active: user.active } });
};

/** DELETE /api/auth/admin/staff/:id */
exports.deleteStaff = async (req, res) => {
  const { id } = req.params;
  const user = await User.findById(id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  if (user.role === 'admin') {
    return res.status(400).json({ message: 'Admin accounts cannot be deleted here' });
  }
  if (user.role === 'delivery') {
    await Vehicle.updateMany({ assignedDriver: user._id }, { $set: { assignedDriver: null } });
  }
  await user.deleteOne();
  return res.json({ message: 'User deleted' });
};
