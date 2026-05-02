const mongoose = require('mongoose');

const StockAdjustmentItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    qty: { type: Number, required: true, min: 0 },
    type: { type: String, enum: ['sell', 'add'], required: true },
  },
  { _id: false },
);

const StockAdjustmentSchema = new mongoose.Schema(
  {
    items: { type: [StockAdjustmentItemSchema], default: [] },
    reason: { type: String, default: '' },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    requestedByName: { type: String, default: '' },
    requestedByRole: { type: String, default: '' },
    requestedAt: { type: Date, default: () => new Date() },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedByName: { type: String, default: '' },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: '' },
  },
  { timestamps: true },
);

StockAdjustmentSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    items: (this.items || []).map((it) => ({ name: it.name, qty: it.qty, type: it.type })),
    reason: this.reason || '',
    status: this.status,
    requestedBy: this.requestedBy ? String(this.requestedBy) : null,
    requestedByName: this.requestedByName || '',
    requestedByRole: this.requestedByRole || '',
    requestedAt: this.requestedAt,
    reviewedBy: this.reviewedBy ? String(this.reviewedBy) : null,
    reviewedByName: this.reviewedByName || '',
    reviewedAt: this.reviewedAt,
    reviewNote: this.reviewNote || '',
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const StockAdjustment = mongoose.model('StockAdjustment', StockAdjustmentSchema);
module.exports = { StockAdjustment };
