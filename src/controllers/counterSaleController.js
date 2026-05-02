const { CounterSale } = require('../models/CounterSale');
const { Customer } = require('../models/Customer');
const { Product } = require('../models/Product');
const customerCtrl = require('./customerController');

function sanitizeItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((it) => ({
      name: String(it.name || '').trim(),
      qty: Math.max(0, Number(it.qty) || 0),
    }))
    .filter((it) => it.name && it.qty > 0);
}

function sumByName(items) {
  const m = new Map();
  for (const it of items) m.set(it.name, (m.get(it.name) || 0) + Number(it.qty || 0));
  return m;
}

async function loadProductsByName(names) {
  if (names.length === 0) return new Map();
  const products = await Product.find({});
  return new Map(products.map((p) => [p.name.toLowerCase(), p]));
}

async function applyStockDelta(newItems, oldItems) {
  const newTotals = sumByName(newItems);
  const oldTotals = sumByName(oldItems);
  const names = new Set([...newTotals.keys(), ...oldTotals.keys()]);
  if (names.size === 0) return;
  const byLower = await loadProductsByName(Array.from(names));
  for (const name of names) {
    const delta = (newTotals.get(name) || 0) - (oldTotals.get(name) || 0);
    if (delta === 0) continue;
    const product = byLower.get(name.toLowerCase());
    if (!product) continue;
    product.stock = Math.max(0, Number(product.stock || 0) - delta);
    await product.save();
  }
}

async function validateAgainstStock(newItems, oldItems = []) {
  const newTotals = sumByName(newItems);
  const oldTotals = sumByName(oldItems);
  const names = Array.from(newTotals.keys());
  if (names.length === 0) return null;
  const byLower = await loadProductsByName(names);
  for (const name of names) {
    const product = byLower.get(name.toLowerCase());
    if (!product) {
      return `"${name}" is not in the product catalog. Pick a product from the list.`;
    }
    const wanted = newTotals.get(name) || 0;
    const already = oldTotals.get(name) || 0;
    const delta = wanted - already;
    if (delta > 0 && delta > Number(product.stock || 0)) {
      const available = Number(product.stock || 0) + already;
      return `Cannot sell ${wanted} of "${product.name}" — only ${available} available in stock.`;
    }
  }
  return null;
}

/** GET /api/counter-sales */
exports.list = async (req, res) => {
  const { from, to, q } = req.query || {};
  const filter = {};
  if (from || to) {
    filter.soldAt = {};
    if (from) filter.soldAt.$gte = new Date(from);
    if (to) {
      const t = new Date(to);
      t.setHours(23, 59, 59, 999);
      filter.soldAt.$lte = t;
    }
  }
  if (q) {
    const re = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ 'customer.name': re }, { 'customer.phone': re }];
  }
  const sales = await CounterSale.find(filter).sort({ soldAt: -1 }).limit(500);
  res.json({ sales: sales.map((s) => s.toSafeJSON()) });
};

/** POST /api/counter-sales */
exports.create = async (req, res) => {
  const { customer, items, note, soldAt } = req.body || {};
  const cleanItems = sanitizeItems(items);
  if (cleanItems.length === 0) return res.status(400).json({ message: 'Add at least one product with quantity' });

  const stockError = await validateAgainstStock(cleanItems, []);
  if (stockError) return res.status(400).json({ message: stockError });

  const cust = await customerCtrl.findOrCreate(customer || {}, req.user);
  if (!cust) return res.status(400).json({ message: 'Customer name is required' });

  const sale = await CounterSale.create({
    customer: {
      id: cust._id,
      name: cust.name,
      phone: cust.phone,
      address: cust.address,
    },
    items: cleanItems,
    note: String(note || ''),
    soldAt: soldAt ? new Date(soldAt) : new Date(),
    recordedBy: req.user._id,
    recordedByName: req.user.name,
    recordedByRole: req.user.role,
  });

  await applyStockDelta(cleanItems, []);

  // Bump customer stats
  const total = cleanItems.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  cust.totalUnits = (cust.totalUnits || 0) + total;
  cust.lastPurchaseAt = sale.soldAt;
  await cust.save();

  res.status(201).json({ sale: sale.toSafeJSON() });
};

/** PATCH /api/counter-sales/:id — counter (own) or admin */
exports.update = async (req, res) => {
  const { id } = req.params;
  const sale = await CounterSale.findById(id);
  if (!sale) return res.status(404).json({ message: 'Sale not found' });
  if (req.user.role === 'counter' && String(sale.recordedBy) !== String(req.user._id)) {
    return res.status(403).json({ message: 'Not allowed' });
  }
  const { customer, items, note, soldAt } = req.body || {};
  const oldItems = (sale.items || []).map((it) => ({ name: it.name, qty: it.qty }));
  let newItems = oldItems;
  if (items != null) {
    newItems = sanitizeItems(items);
    const stockError = await validateAgainstStock(newItems, oldItems);
    if (stockError) return res.status(400).json({ message: stockError });
    sale.items = newItems;
  }
  if (note != null) sale.note = String(note);
  if (soldAt) sale.soldAt = new Date(soldAt);
  if (customer) {
    const cust = await customerCtrl.findOrCreate(customer, req.user);
    if (cust) {
      sale.customer = {
        id: cust._id,
        name: cust.name,
        phone: cust.phone,
        address: cust.address,
      };
    }
  }
  await sale.save();
  if (items != null) {
    await applyStockDelta(newItems, oldItems);
  }
  res.json({ sale: sale.toSafeJSON() });
};

/** DELETE /api/counter-sales/:id — restore stock */
exports.remove = async (req, res) => {
  const { id } = req.params;
  const sale = await CounterSale.findById(id);
  if (!sale) return res.status(404).json({ message: 'Sale not found' });
  if (req.user.role === 'counter' && String(sale.recordedBy) !== String(req.user._id)) {
    return res.status(403).json({ message: 'Not allowed' });
  }
  const oldItems = (sale.items || []).map((it) => ({ name: it.name, qty: it.qty }));
  await sale.deleteOne();
  await applyStockDelta([], oldItems);
  res.json({ message: 'Sale removed', id });
};
