const { Vehicle } = require('../models/Vehicle');
const { User } = require('../models/User');

const STATUSES = ['active', 'inactive'];

async function resolveDriver(driverId) {
  if (driverId == null || driverId === '') return null;
  const driver = await User.findById(driverId);
  if (!driver || driver.role !== 'delivery') {
    const err = new Error('Assigned driver must be an existing delivery user');
    err.status = 400;
    throw err;
  }
  return driver._id;
}

/** GET /api/vehicles — admin: all; delivery: their own */
exports.list = async (req, res) => {
  if (req.user.role === 'delivery') {
    // Primary: vehicles whose assignedDriver = current user
    let vehicles = await Vehicle.find({ assignedDriver: req.user._id })
      .populate('assignedDriver', 'name phone avatarUrl')
      .sort({ plate: 1 });

    // Fallback: legacy assignment via User.vehicleId (plate string).
    // If admin set the plate on the user but the Vehicle.assignedDriver was
    // never synced, fix it now and include that vehicle in the response.
    if (vehicles.length === 0 && req.user.vehicleId) {
      const plate = String(req.user.vehicleId).toUpperCase().trim();
      const v = await Vehicle.findOne({ plate });
      if (v) {
        if (String(v.assignedDriver || '') !== String(req.user._id)) {
          v.assignedDriver = req.user._id;
          await v.save();
        }
        const populated = await v.populate('assignedDriver', 'name phone avatarUrl');
        vehicles = [populated];
      }
    }
    return res.json({ vehicles: vehicles.map((v) => v.toSafeJSON()) });
  }

  const vehicles = await Vehicle.find({})
    .populate('assignedDriver', 'name phone avatarUrl')
    .sort({ plate: 1 });
  res.json({ vehicles: vehicles.map((v) => v.toSafeJSON()) });
};

/** POST /api/vehicles — admin */
exports.create = async (req, res) => {
  const { plate, model, route, status, assignedDriver, notes } = req.body || {};
  if (!plate || !model) return res.status(400).json({ message: 'Plate and model are required' });
  const cleanPlate = String(plate).toUpperCase().trim();
  const exists = await Vehicle.findOne({ plate: cleanPlate });
  if (exists) return res.status(409).json({ message: 'A vehicle with this plate already exists' });
  if (status && !STATUSES.includes(status)) return res.status(400).json({ message: 'Invalid status' });
  let driverId = null;
  try { driverId = await resolveDriver(assignedDriver); } catch (e) { return res.status(e.status || 400).json({ message: e.message }); }

  const vehicle = await Vehicle.create({
    plate: cleanPlate,
    model: String(model).trim(),
    route: route || '',
    status: status || 'active',
    assignedDriver: driverId,
    notes: notes || '',
  });

  const populated = await vehicle.populate('assignedDriver', 'name phone avatarUrl');
  res.status(201).json({ vehicle: populated.toSafeJSON() });
};

/** PATCH /api/vehicles/:id — admin */
exports.update = async (req, res) => {
  const { id } = req.params;
  const vehicle = await Vehicle.findById(id);
  if (!vehicle) return res.status(404).json({ message: 'Vehicle not found' });

  const { plate, model, route, status, assignedDriver, notes } = req.body || {};

  if (plate != null) {
    const cleanPlate = String(plate).toUpperCase().trim();
    if (cleanPlate !== vehicle.plate) {
      const taken = await Vehicle.findOne({ plate: cleanPlate });
      if (taken) return res.status(409).json({ message: 'Plate already in use' });
      vehicle.plate = cleanPlate;
    }
  }
  if (model != null) vehicle.model = String(model).trim();
  if (route != null) vehicle.route = String(route);
  if (status != null) {
    if (!STATUSES.includes(status)) return res.status(400).json({ message: 'Invalid status' });
    vehicle.status = status;
  }
  if (notes != null) vehicle.notes = String(notes);
  if (assignedDriver !== undefined) {
    try { vehicle.assignedDriver = await resolveDriver(assignedDriver); }
    catch (e) { return res.status(e.status || 400).json({ message: e.message }); }
  }

  await vehicle.save();
  const populated = await vehicle.populate('assignedDriver', 'name phone avatarUrl');
  res.json({ vehicle: populated.toSafeJSON() });
};

/** DELETE /api/vehicles/:id — admin */
exports.remove = async (req, res) => {
  const { id } = req.params;
  const vehicle = await Vehicle.findById(id);
  if (!vehicle) return res.status(404).json({ message: 'Vehicle not found' });
  await vehicle.deleteOne();
  res.json({ message: 'Vehicle deleted', id });
};
