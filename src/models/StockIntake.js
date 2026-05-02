const mongoose = require('mongoose');

const IntakeItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, default: '' },
    sku: { type: String, default: '' },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: true },
);

const StockIntakeSchema = new mongoose.Schema(
  {
    intakeNumber: { type: String, unique: true, sparse: true },
    receivedAt: { type: Date, default: Date.now },
    items: { type: [IntakeItemSchema], default: [] },
    notes: { type: String, default: '' },
    receivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    receivedByName: { type: String, default: '' },
    receivedByRole: { type: String, default: '' },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedByName: { type: String, default: '' },
    verifiedByRole: { type: String, enum: ['admin', 'counter', null], default: null },
    verifiedAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ['pending', 'verified', 'rejected'],
      default: 'pending',
      index: true,
    },
  },
  { timestamps: true },
);

StockIntakeSchema.virtual('totalUnits').get(function () {
  return (this.items || []).reduce((s, it) => s + (it.quantity || 0), 0);
});

StockIntakeSchema.set('toJSON', { virtuals: true });

StockIntakeSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    intakeNumber: this.intakeNumber,
    receivedAt: this.receivedAt,
    items: (this.items || []).map((it) => ({
      id: it._id.toString(),
      product: it.product?.toString?.() || null,
      productName: it.productName,
      sku: it.sku,
      quantity: it.quantity,
    })),
    totalUnits: this.totalUnits,
    notes: this.notes,
    receivedBy: this.receivedBy ? this.receivedBy.toString?.() : null,
    receivedByName: this.receivedByName,
    receivedByRole: this.receivedByRole,
    verifiedBy: this.verifiedBy ? this.verifiedBy.toString?.() : null,
    verifiedByName: this.verifiedByName,
    verifiedByRole: this.verifiedByRole,
    verifiedAt: this.verifiedAt,
    status: this.status,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

module.exports = { StockIntake: mongoose.model('StockIntake', StockIntakeSchema) };
