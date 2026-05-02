const { Supplier } = require('../models/Supplier');

/** GET /api/suppliers
 *  - admin: see all (filter by ?status)
 *  - counter: see all approved + own pending/rejected
 */
exports.list = async (req, res) => {
  const { status } = req.query || {};
  let filter = {};
  if (status) filter.approvalStatus = status;
  if (req.user.role === 'counter' && !status) {
    filter = {
      $or: [
        { approvalStatus: 'approved' },
        { requestedBy: req.user._id },
      ],
    };
  }
  const suppliers = await Supplier.find(filter).sort({ createdAt: -1 });
  res.json({ suppliers: suppliers.map((s) => s.toSafeJSON()) });
};

/** POST /api/suppliers
 *  Admin → auto-approved. Counter → pending.
 */
exports.create = async (req, res) => {
  const { name, contactPerson, phone, email, city, address, notes, rating, active } = req.body || {};
  if (!String(name || '').trim()) return res.status(400).json({ message: 'Supplier name is required' });
  const isAdmin = req.user.role === 'admin';
  const supplier = await Supplier.create({
    name: String(name).trim(),
    contactPerson: String(contactPerson || '').trim(),
    phone: String(phone || '').trim(),
    email: String(email || '').trim(),
    city: String(city || '').trim(),
    address: String(address || '').trim(),
    notes: String(notes || ''),
    rating: Math.max(0, Math.min(5, Number(rating) || 0)),
    active: active !== false,
    approvalStatus: isAdmin ? 'approved' : 'pending',
    requestedBy: req.user._id,
    requestedByName: req.user.name,
    requestedByRole: req.user.role,
    reviewedBy: isAdmin ? req.user._id : null,
    reviewedByName: isAdmin ? req.user.name : '',
    reviewedAt: isAdmin ? new Date() : null,
  });
  res.status(201).json({ supplier: supplier.toSafeJSON() });
};

/** PATCH /api/suppliers/:id — admin or owning-counter (while pending) */
exports.update = async (req, res) => {
  const { id } = req.params;
  const supplier = await Supplier.findById(id);
  if (!supplier) return res.status(404).json({ message: 'Supplier not found' });
  if (req.user.role !== 'admin') {
    if (String(supplier.requestedBy) !== String(req.user._id) || supplier.approvalStatus !== 'pending') {
      return res.status(403).json({ message: 'Not allowed' });
    }
  }
  const { name, contactPerson, phone, email, city, address, notes, rating, active } = req.body || {};
  if (name != null) supplier.name = String(name).trim();
  if (contactPerson != null) supplier.contactPerson = String(contactPerson).trim();
  if (phone != null) supplier.phone = String(phone).trim();
  if (email != null) supplier.email = String(email).trim();
  if (city != null) supplier.city = String(city).trim();
  if (address != null) supplier.address = String(address).trim();
  if (notes != null) supplier.notes = String(notes);
  if (rating != null) supplier.rating = Math.max(0, Math.min(5, Number(rating) || 0));
  if (active != null && req.user.role === 'admin') supplier.active = !!active;
  await supplier.save();
  res.json({ supplier: supplier.toSafeJSON() });
};

/** PATCH /api/suppliers/:id/review — admin */
exports.review = async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: 'Admin only' });
  const { id } = req.params;
  const { action, note } = req.body || {};
  if (!['approve', 'reject'].includes(action)) {
    return res.status(400).json({ message: 'Action must be approve or reject' });
  }
  const supplier = await Supplier.findById(id);
  if (!supplier) return res.status(404).json({ message: 'Supplier not found' });
  if (supplier.approvalStatus !== 'pending') {
    return res.status(400).json({ message: 'Already reviewed' });
  }
  supplier.approvalStatus = action === 'approve' ? 'approved' : 'rejected';
  supplier.reviewedBy = req.user._id;
  supplier.reviewedByName = req.user.name;
  supplier.reviewedAt = new Date();
  supplier.reviewNote = String(note || '');
  await supplier.save();
  res.json({ supplier: supplier.toSafeJSON() });
};

/** DELETE /api/suppliers/:id */
exports.remove = async (req, res) => {
  const { id } = req.params;
  const supplier = await Supplier.findById(id);
  if (!supplier) return res.status(404).json({ message: 'Supplier not found' });
  if (req.user.role !== 'admin') {
    if (String(supplier.requestedBy) !== String(req.user._id) || supplier.approvalStatus !== 'pending') {
      return res.status(403).json({ message: 'Not allowed' });
    }
  }
  await supplier.deleteOne();
  res.json({ message: 'Supplier removed', id });
};
