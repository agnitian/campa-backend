const { Customer } = require('../models/Customer');

/** GET /api/customers — list / search */
exports.list = async (req, res) => {
  const q = String(req.query.q || '').trim();
  const filter = {};
  if (q) {
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: re }, { phone: re }, { address: re }];
  }
  const customers = await Customer.find(filter).sort({ updatedAt: -1 }).limit(200);
  res.json({ customers: customers.map((c) => c.toSafeJSON()) });
};

/** POST /api/customers */
exports.create = async (req, res) => {
  const { name, phone, address, notes } = req.body || {};
  if (!String(name || '').trim()) return res.status(400).json({ message: 'Name is required' });
  const customer = await Customer.create({
    name: String(name).trim(),
    phone: String(phone || '').trim(),
    address: String(address || '').trim(),
    notes: String(notes || ''),
    createdBy: req.user._id,
  });
  res.status(201).json({ customer: customer.toSafeJSON() });
};

/** PATCH /api/customers/:id */
exports.update = async (req, res) => {
  const { id } = req.params;
  const customer = await Customer.findById(id);
  if (!customer) return res.status(404).json({ message: 'Customer not found' });
  const { name, phone, address, notes } = req.body || {};
  if (name != null) customer.name = String(name).trim();
  if (phone != null) customer.phone = String(phone).trim();
  if (address != null) customer.address = String(address).trim();
  if (notes != null) customer.notes = String(notes);
  await customer.save();
  res.json({ customer: customer.toSafeJSON() });
};

/** DELETE /api/customers/:id — admin only */
exports.remove = async (req, res) => {
  const { id } = req.params;
  const c = await Customer.findById(id);
  if (!c) return res.status(404).json({ message: 'Customer not found' });
  await c.deleteOne();
  res.json({ message: 'Customer deleted', id });
};

/** Internal helper: find an existing customer matching name+phone, or create one. */
exports.findOrCreate = async ({ name, phone, address }, user) => {
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;
  const cleanPhone = String(phone || '').trim();
  const filter = cleanPhone
    ? { phone: cleanPhone }
    : { name: new RegExp(`^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
  let customer = await Customer.findOne(filter);
  if (!customer) {
    customer = await Customer.create({
      name: cleanName,
      phone: cleanPhone,
      address: String(address || '').trim(),
      createdBy: user?._id || null,
    });
  } else {
    let touched = false;
    if (address && !customer.address) { customer.address = String(address).trim(); touched = true; }
    if (cleanPhone && !customer.phone) { customer.phone = cleanPhone; touched = true; }
    if (touched) await customer.save();
  }
  return customer;
};
