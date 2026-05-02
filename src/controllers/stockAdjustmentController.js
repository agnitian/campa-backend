const { StockAdjustment } = require('../models/StockAdjustment');
const { Product } = require('../models/Product');

function sanitizeItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((it) => ({
      name: String(it.name || '').trim(),
      qty: Math.max(0, Number(it.qty) || 0),
      type: it.type === 'add' ? 'add' : 'sell',
    }))
    .filter((it) => it.name && it.qty > 0);
}

async function applyAdjustment(items) {
  if (!items?.length) return;
  const products = await Product.find({});
  const byLower = new Map(products.map((p) => [p.name.toLowerCase(), p]));
  for (const it of items) {
    const product = byLower.get(it.name.toLowerCase());
    if (!product) continue;
    const sign = it.type === 'add' ? 1 : -1;
    product.stock = Math.max(0, Number(product.stock || 0) + sign * Number(it.qty || 0));
    await product.save();
  }
}

/** GET /api/stock-adjustments — counter sees own pending+approved+rejected; admin sees all */
exports.list = async (req, res) => {
  const filter = {};
  if (req.user.role === 'counter') filter.requestedBy = req.user._id;
  if (req.query.status) filter.status = req.query.status;
  const items = await StockAdjustment.find(filter).sort({ createdAt: -1 }).limit(500);
  res.json({ adjustments: items.map((a) => a.toSafeJSON()) });
};

/** POST /api/stock-adjustments — counter or admin */
exports.create = async (req, res) => {
  const { items, reason } = req.body || {};
  const cleanItems = sanitizeItems(items);
  if (cleanItems.length === 0) {
    return res.status(400).json({ message: 'Add at least one product with quantity and type' });
  }
  // Admin can self-approve immediately
  const isAdmin = req.user.role === 'admin';
  const adj = await StockAdjustment.create({
    items: cleanItems,
    reason: String(reason || ''),
    status: isAdmin ? 'approved' : 'pending',
    requestedBy: req.user._id,
    requestedByName: req.user.name,
    requestedByRole: req.user.role,
    requestedAt: new Date(),
    reviewedBy: isAdmin ? req.user._id : null,
    reviewedByName: isAdmin ? req.user.name : '',
    reviewedAt: isAdmin ? new Date() : null,
    reviewNote: '',
  });
  if (isAdmin) await applyAdjustment(cleanItems);
  res.status(201).json({ adjustment: adj.toSafeJSON() });
};

/** PATCH /api/stock-adjustments/:id/review — admin only */
exports.review = async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: 'Admin only' });
  const { id } = req.params;
  const { action, note } = req.body || {};
  if (!['approve', 'reject'].includes(action)) {
    return res.status(400).json({ message: 'Action must be approve or reject' });
  }
  const adj = await StockAdjustment.findById(id);
  if (!adj) return res.status(404).json({ message: 'Adjustment not found' });
  if (adj.status !== 'pending') return res.status(400).json({ message: 'Already reviewed' });
  adj.status = action === 'approve' ? 'approved' : 'rejected';
  adj.reviewedBy = req.user._id;
  adj.reviewedByName = req.user.name;
  adj.reviewedAt = new Date();
  adj.reviewNote = String(note || '');
  await adj.save();
  if (action === 'approve') await applyAdjustment(adj.items);
  res.json({ adjustment: adj.toSafeJSON() });
};

/** DELETE /api/stock-adjustments/:id — admin or owning counter while still pending */
exports.remove = async (req, res) => {
  const { id } = req.params;
  const adj = await StockAdjustment.findById(id);
  if (!adj) return res.status(404).json({ message: 'Adjustment not found' });
  if (req.user.role !== 'admin') {
    if (String(adj.requestedBy) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not allowed' });
    }
    if (adj.status !== 'pending') {
      return res.status(400).json({ message: 'Cannot delete a reviewed adjustment' });
    }
  }
  await adj.deleteOne();
  res.json({ message: 'Adjustment removed', id });
};
