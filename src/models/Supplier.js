const mongoose = require('mongoose');

const SupplierSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    contactPerson: { type: String, default: '', trim: true },
    phone: { type: String, default: '', trim: true },
    email: { type: String, default: '', trim: true, lowercase: true },
    city: { type: String, default: '', trim: true },
    address: { type: String, default: '', trim: true },
    notes: { type: String, default: '' },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    active: { type: Boolean, default: true },
    approvalStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    requestedByName: { type: String, default: '' },
    requestedByRole: { type: String, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedByName: { type: String, default: '' },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: '' },
  },
  { timestamps: true },
);

SupplierSchema.index({ name: 1 });

SupplierSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    name: this.name,
    contactPerson: this.contactPerson,
    phone: this.phone,
    email: this.email,
    city: this.city,
    address: this.address,
    notes: this.notes,
    rating: this.rating,
    active: this.active,
    approvalStatus: this.approvalStatus,
    requestedBy: this.requestedBy ? String(this.requestedBy) : null,
    requestedByName: this.requestedByName || '',
    requestedByRole: this.requestedByRole || '',
    reviewedBy: this.reviewedBy ? String(this.reviewedBy) : null,
    reviewedByName: this.reviewedByName || '',
    reviewedAt: this.reviewedAt,
    reviewNote: this.reviewNote || '',
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const Supplier = mongoose.model('Supplier', SupplierSchema);
module.exports = { Supplier };
