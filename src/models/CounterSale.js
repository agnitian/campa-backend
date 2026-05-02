const mongoose = require('mongoose');

const CounterSaleItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    qty: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const CounterSaleSchema = new mongoose.Schema(
  {
    customer: {
      id: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
      name: { type: String, default: '', trim: true },
      phone: { type: String, default: '', trim: true },
      address: { type: String, default: '', trim: true },
    },
    items: { type: [CounterSaleItemSchema], default: [] },
    note: { type: String, default: '' },
    soldAt: { type: Date, default: () => new Date() },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    recordedByName: { type: String, default: '' },
    recordedByRole: { type: String, default: '' },
  },
  { timestamps: true },
);

CounterSaleSchema.virtual('totalUnits').get(function () {
  return (this.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0);
});

CounterSaleSchema.set('toJSON', { virtuals: true });

CounterSaleSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    customer: {
      id: this.customer?.id ? this.customer.id.toString() : null,
      name: this.customer?.name || '',
      phone: this.customer?.phone || '',
      address: this.customer?.address || '',
    },
    items: (this.items || []).map((it) => ({ name: it.name, qty: it.qty })),
    note: this.note || '',
    soldAt: this.soldAt,
    totalUnits: this.totalUnits,
    recordedBy: this.recordedBy ? String(this.recordedBy) : null,
    recordedByName: this.recordedByName || '',
    recordedByRole: this.recordedByRole || '',
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const CounterSale = mongoose.model('CounterSale', CounterSaleSchema);
module.exports = { CounterSale };
