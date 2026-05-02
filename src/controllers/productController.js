const { Product } = require('../models/Product');

/** GET /api/products */
exports.list = async (req, res) => {
  const products = await Product.find({}).sort({ name: 1 });
  res.json({ products: products.map((p) => p.toSafeJSON()) });
};

/** POST /api/products — admin */
exports.create = async (req, res) => {
  const { sku, name, stock, active } = req.body || {};
  const product = await Product.create({
    sku: String(sku || '').trim(),
    name: String(name || '').trim(),
    stock: Number(stock) || 0,
    active: active !== false,
  });
  res.status(201).json({ product: product.toSafeJSON() });
};

/** PATCH /api/products/:id — admin */
exports.update = async (req, res) => {
  const { id } = req.params;
  const product = await Product.findById(id);
  if (!product) return res.status(404).json({ message: 'Product not found' });
  const { sku, name, stock, active } = req.body || {};
  if (sku != null) product.sku = String(sku).trim();
  if (name != null) product.name = String(name).trim();
  if (stock != null) product.stock = Math.max(0, Number(stock) || 0);
  if (active != null) product.active = !!active;
  await product.save();
  res.json({ product: product.toSafeJSON() });
};

/** PATCH /api/products/:id/stock  { delta } — admin/counter */
exports.adjustStock = async (req, res) => {
  const { id } = req.params;
  const { delta } = req.body || {};
  const n = Number(delta);
  if (!Number.isFinite(n) || n === 0) {
    return res.status(400).json({ message: 'A non-zero delta is required' });
  }
  const product = await Product.findById(id);
  if (!product) return res.status(404).json({ message: 'Product not found' });
  product.stock = Math.max(0, (product.stock || 0) + n);
  await product.save();
  res.json({ product: product.toSafeJSON() });
};

/** DELETE /api/products/:id — admin */
exports.remove = async (req, res) => {
  const { id } = req.params;
  const product = await Product.findById(id);
  if (!product) return res.status(404).json({ message: 'Product not found' });
  await product.deleteOne();
  res.json({ ok: true });
};
