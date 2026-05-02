const mongoose = require('mongoose');

const TripItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    qty: { type: Number, required: true, min: 0 },
    price: { type: Number, default: 0, min: 0 }, // unit price
  },
  { _id: false },
);

const ReturnItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    qty: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const ReturnRequestSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['none', 'pending', 'approved', 'rejected'],
      default: 'none',
    },
    items: { type: [ReturnItemSchema], default: [] },
    note: { type: String, default: '' },
    submittedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewNote: { type: String, default: '' },
  },
  { _id: false },
);

const SaleSchema = new mongoose.Schema(
  {
    customer: {
      name: { type: String, required: true, trim: true },
      address: { type: String, default: '' },
      phone: { type: String, default: '' },
    },
    items: { type: [TripItemSchema], default: [] },
    date: { type: Date, default: Date.now },
    note: { type: String, default: '' },
  },
  { timestamps: true },
);

const TripSchema = new mongoose.Schema(
  {
    tripNumber: { type: String, required: true, unique: true, trim: true },
    driver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    vehicle: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle', default: null },
    store: {
      name: { type: String, default: '', trim: true },
      address: { type: String, default: '' },
    },
    date: { type: Date, required: true },
    status: {
      type: String,
      enum: ['pending', 'in-progress', 'completed', 'cancelled'],
      default: 'pending',
    },
    items: { type: [TripItemSchema], default: [] },
    sales: { type: [SaleSchema], default: [] },
    notes: { type: String, default: '' },
    returnRequest: { type: ReturnRequestSchema, default: () => ({ status: 'none', items: [] }) },
  },
  { timestamps: true },
);

TripSchema.virtual('loadedUnits').get(function () {
  return (this.items || []).reduce((sum, it) => sum + (Number(it.qty) || 0), 0);
});

TripSchema.virtual('totalUnits').get(function () {
  return (this.sales || []).reduce(
    (sum, sale) => sum + (sale.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0),
    0,
  );
});

TripSchema.virtual('totalAmount').get(function () {
  return (this.sales || []).reduce(
    (sum, sale) => sum + (sale.items || []).reduce(
      (s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0),
      0,
    ),
    0,
  );
});

TripSchema.methods.toSafeJSON = function toSafeJSON() {
  const driverDoc = this.driver && typeof this.driver === 'object' && this.driver.name ? this.driver : null;
  const vehicleDoc = this.vehicle && typeof this.vehicle === 'object' && this.vehicle.plate ? this.vehicle : null;
  return {
    id: this._id.toString(),
    tripNumber: this.tripNumber,
    driver: driverDoc
      ? { id: driverDoc._id.toString(), name: driverDoc.name, phone: driverDoc.phone, avatarUrl: driverDoc.avatarUrl || null }
      : this.driver
        ? { id: this.driver.toString() }
        : null,
    vehicle: vehicleDoc
      ? { id: vehicleDoc._id.toString(), plate: vehicleDoc.plate, model: vehicleDoc.model, route: vehicleDoc.route }
      : this.vehicle
        ? { id: this.vehicle.toString() }
        : null,
    store: this.store,
    date: this.date,
    status: this.status,
    items: (this.items || []).map((it) => ({ name: it.name, qty: it.qty, price: it.price })),
    sales: (this.sales || []).map((sale) => ({
      id: sale._id ? sale._id.toString() : null,
      customer: {
        name: sale.customer?.name || '',
        address: sale.customer?.address || '',
        phone: sale.customer?.phone || '',
      },
      items: (sale.items || []).map((it) => ({ name: it.name, qty: it.qty, price: it.price })),
      date: sale.date || null,
      note: sale.note || '',
      totalUnits: (sale.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0),
      totalAmount: (sale.items || []).reduce(
        (s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0),
        0,
      ),
      createdAt: sale.createdAt || null,
      updatedAt: sale.updatedAt || null,
    })),
    loadedUnits: this.loadedUnits,
    totalUnits: this.totalUnits,
    totalAmount: this.totalAmount,
    notes: this.notes,
    returnRequest: this.returnRequest
      ? {
          status: this.returnRequest.status || 'none',
          items: (this.returnRequest.items || []).map((it) => ({ name: it.name, qty: it.qty })),
          note: this.returnRequest.note || '',
          submittedAt: this.returnRequest.submittedAt || null,
          reviewedAt: this.returnRequest.reviewedAt || null,
          reviewedBy:
            this.returnRequest.reviewedBy && typeof this.returnRequest.reviewedBy === 'object' && this.returnRequest.reviewedBy.name
              ? { id: this.returnRequest.reviewedBy._id.toString(), name: this.returnRequest.reviewedBy.name }
              : this.returnRequest.reviewedBy
                ? { id: this.returnRequest.reviewedBy.toString() }
                : null,
          reviewNote: this.returnRequest.reviewNote || '',
        }
      : { status: 'none', items: [] },
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

module.exports = { Trip: mongoose.model('Trip', TripSchema) };
