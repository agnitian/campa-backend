const { StockIntake } = require('../models/StockIntake');
const { Product } = require('../models/Product');

async function genIntakeNumber() {
  const today = new Date();
  const ymd = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const count = await StockIntake.countDocuments({ createdAt: { $gte: todayStart } });
  return `IN-${ymd}-${String(count + 1).padStart(3, '0')}`;
}

async function shape(intake) {
  const populated = await StockIntake.findById(intake._id);
  return populated.toSafeJSON();
}

/** GET /api/intakes */
exports.list = async (req, res) => {
  const { status, from, to } = req.query;
  const filter = {};
  if (status) filter.status = status;
  if (from || to) {
    filter.receivedAt = {};
    if (from) filter.receivedAt.$gte = new Date(from);
    if (to) filter.receivedAt.$lte = new Date(`${to}T23:59:59`);
  }
  const intakes = await StockIntake.find(filter).sort({ receivedAt: -1, createdAt: -1 });
  res.json({ intakes: intakes.map((i) => i.toSafeJSON()) });
};

/** POST /api/intakes */
exports.create = async (req, res) => {
  const { receivedAt, items, notes } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'At least one item is required' });
  }

  const resolvedItems = [];
  for (const raw of items) {
    if (!raw || !raw.product) {
      return res.status(400).json({ message: 'Each item must include a product' });
    }
    const qty = Number(raw.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({ message: 'Each item must have a positive quantity' });
    }
    const product = await Product.findById(raw.product);
    if (!product) return res.status(400).json({ message: `Product not found: ${raw.product}` });
    resolvedItems.push({
      product: product._id,
      productName: product.name,
      sku: product.sku,
      quantity: qty,
    });
  }

  const intakeNumber = await genIntakeNumber();
  const isAdmin = req.user.role === 'admin';
  const intake = await StockIntake.create({
    intakeNumber,
    receivedAt: receivedAt ? new Date(receivedAt) : new Date(),
    items: resolvedItems,
    notes: notes || '',
    receivedBy: req.user._id,
    receivedByName: req.user.name,
    receivedByRole: req.user.role,
    status: isAdmin ? 'verified' : 'pending',
    verifiedBy: isAdmin ? req.user._id : null,
    verifiedByName: isAdmin ? req.user.name : '',
    verifiedByRole: isAdmin ? 'admin' : null,
    verifiedAt: isAdmin ? new Date() : null,
  });

  for (const it of resolvedItems) {
    await Product.findByIdAndUpdate(it.product, { $inc: { stock: it.quantity } });
  }

  res.status(201).json({ intake: await shape(intake) });
};

/** PATCH /api/intakes/:id/verify — admin */
exports.verify = async (req, res) => {
  const intake = await StockIntake.findById(req.params.id);
  if (!intake) return res.status(404).json({ message: 'Intake not found' });
  if (intake.status === 'verified') return res.status(400).json({ message: 'Already verified' });
  if (intake.status === 'rejected') return res.status(400).json({ message: 'Cannot verify a rejected intake' });
  intake.status = 'verified';
  intake.verifiedBy = req.user._id;
  intake.verifiedByName = req.user.name;
  intake.verifiedByRole = req.user.role === 'counter' ? 'counter' : 'admin';
  intake.verifiedAt = new Date();
  await intake.save();
  res.json({ intake: await shape(intake) });
};

/** PATCH /api/intakes/:id/reject — admin (reverses stock) */
exports.reject = async (req, res) => {
  const intake = await StockIntake.findById(req.params.id);
  if (!intake) return res.status(404).json({ message: 'Intake not found' });
  if (intake.status === 'rejected') return res.status(400).json({ message: 'Already rejected' });
  for (const it of intake.items) {
    if (it.product && it.quantity) {
      await Product.findByIdAndUpdate(it.product, { $inc: { stock: -it.quantity } });
    }
  }
  intake.status = 'rejected';
  intake.verifiedBy = req.user._id;
  intake.verifiedByName = req.user.name;
  intake.verifiedByRole = 'admin';
  intake.verifiedAt = new Date();
  if (req.body?.reason) intake.notes = `${intake.notes ? intake.notes + '\n' : ''}Rejected: ${req.body.reason}`;
  await intake.save();
  res.json({ intake: await shape(intake) });
};

/** DELETE /api/intakes/:id — admin (reverses stock if not already rejected) */
exports.remove = async (req, res) => {
  const intake = await StockIntake.findById(req.params.id);
  if (!intake) return res.status(404).json({ message: 'Intake not found' });
  if (intake.status !== 'rejected') {
    for (const it of intake.items) {
      if (it.product && it.quantity) {
        await Product.findByIdAndUpdate(it.product, { $inc: { stock: -it.quantity } });
      }
    }
  }
  await intake.deleteOne();
  res.json({ ok: true });
};
