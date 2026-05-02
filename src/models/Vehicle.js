const mongoose = require('mongoose');

const VehicleSchema = new mongoose.Schema(
  {
    plate: { type: String, required: true, unique: true, trim: true, uppercase: true },
    model: { type: String, required: true, trim: true },
    route: { type: String, default: '' }, // primary route / area covered
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
    },
    assignedDriver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    notes: { type: String, default: '' },
  },
  { timestamps: true },
);

VehicleSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    plate: this.plate,
    model: this.model,
    route: this.route,
    status: this.status,
    assignedDriver: this.assignedDriver
      ? typeof this.assignedDriver === 'object' && this.assignedDriver.name
        ? { id: this.assignedDriver._id.toString(), name: this.assignedDriver.name, phone: this.assignedDriver.phone }
        : { id: this.assignedDriver.toString() }
      : null,
    notes: this.notes,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

module.exports = { Vehicle: mongoose.model('Vehicle', VehicleSchema) };
