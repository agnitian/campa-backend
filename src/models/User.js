const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const ROLES = ['admin', 'counter', 'delivery'];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    role: { type: String, enum: ROLES, required: true, index: true },

    // Admin only
    email: {
      type: String,
      lowercase: true,
      trim: true,
      sparse: true,
      unique: true,
    },
    passwordHash: { type: String },

    // Required for counter/delivery (used as primary contact identifier)
    phone: {
      type: String,
      trim: true,
      sparse: true,
      unique: true,
      default: null,
    },

    // Delivery / Counter only — store the bcrypt hash of the 6-digit PIN
    pinHash: { type: String },

    // Optional metadata (e.g., assigned vehicle for delivery staff)
    vehicleId: { type: String, default: null },
    avatarUrl: { type: String, default: null },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

userSchema.methods.verifyPassword = function (password) {
  if (!this.passwordHash) return false;
  return bcrypt.compare(password, this.passwordHash);
};

userSchema.methods.verifyPin = function (pin) {
  if (!this.pinHash) return false;
  return bcrypt.compare(pin, this.pinHash);
};

userSchema.statics.hashPassword = function (password) {
  return bcrypt.hash(password, 10);
};

userSchema.statics.hashPin = function (pin) {
  return bcrypt.hash(pin, 10);
};

userSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    name: this.name,
    role: this.role,
    email: this.email || null,
    phone: this.phone || null,
    vehicleId: this.vehicleId || null,
    avatarUrl: this.avatarUrl || null,
  };
};

const User = mongoose.model('User', userSchema);

module.exports = { User, ROLES };
