require('dotenv').config();
const mongoose = require('mongoose');
const { connectDB } = require('./config/db');
const { User } = require('./models/User');

async function upsertAdmin() {
  const email = (process.env.SEED_ADMIN_EMAIL || '').toLowerCase().trim();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME || 'R.L. Admin';
  if (!email || !password) {
    console.warn('[seed] skipping admin (missing SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD)');
    return null;
  }
  const passwordHash = await User.hashPassword(password);
  const user = await User.findOneAndUpdate(
    { email, role: 'admin' },
    { name, role: 'admin', email, passwordHash, active: true },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  console.log(`[seed] admin: ${email} / ${password}`);
  return user;
}

async function upsertPinUser({ role, name, pin, phone }) {
  if (!name || !pin) {
    console.warn(`[seed] skipping ${role} (missing name or pin)`);
    return null;
  }
  if (!/^\d{6}$/.test(String(pin))) {
    console.warn(`[seed] skipping ${role} — pin must be exactly 6 digits`);
    return null;
  }
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  if (!cleanPhone || cleanPhone.length < 10) {
    console.warn(`[seed] skipping ${role} — a valid phone is required`);
    return null;
  }
  const pinHash = await User.hashPin(String(pin));
  const user = await User.findOneAndUpdate(
    { phone: cleanPhone },
    { name, role, phone: cleanPhone, pinHash, active: true },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  console.log(`[seed] ${role}: name="${name}" phone=${cleanPhone} pin=${pin}`);
  return user;
}

(async () => {
  try {
    await connectDB(process.env.MONGODB_URI);

    await upsertAdmin();
    await upsertPinUser({
      role: 'counter',
      name: process.env.SEED_COUNTER_NAME,
      phone: process.env.SEED_COUNTER_PHONE || '9999900001',
      pin: process.env.SEED_COUNTER_PIN,
    });
    await upsertPinUser({
      role: 'delivery',
      name: process.env.SEED_DELIVERY_NAME,
      phone: process.env.SEED_DELIVERY_PHONE || '9999900002',
      pin: process.env.SEED_DELIVERY_PIN,
    });

    console.log('[seed] done');
  } catch (err) {
    console.error('[seed] failed:', err);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
