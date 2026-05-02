const mongoose = require('mongoose');

const CustomerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, default: '', trim: true },
    address: { type: String, default: '', trim: true },
    notes: { type: String, default: '' },
    totalUnits: { type: Number, default: 0 },
    lastPurchaseAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

CustomerSchema.index({ name: 1 });
CustomerSchema.index({ phone: 1 });

CustomerSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    name: this.name,
    phone: this.phone,
    address: this.address,
    notes: this.notes,
    totalUnits: this.totalUnits,
    lastPurchaseAt: this.lastPurchaseAt,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const Customer = mongoose.model('Customer', CustomerSchema);
module.exports = { Customer };
