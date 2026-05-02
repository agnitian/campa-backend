const mongoose = require('mongoose');

const ProductSchema = new mongoose.Schema(
  {
    sku: { type: String, default: '', trim: true },
    name: { type: String, default: '', trim: true },
    stock: { type: Number, default: 0, min: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

ProductSchema.methods.toSafeJSON = function () {
  return {
    id: this._id.toString(),
    sku: this.sku,
    name: this.name,
    stock: this.stock,
    active: this.active,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

const Product = mongoose.model('Product', ProductSchema);

// Drop legacy unique index on sku if present (duplicates are now allowed)
Product.on('index', () => {});
mongoose.connection.once('open', async () => {
  try {
    const indexes = await Product.collection.indexes();
    if (indexes.some((i) => i.name === 'sku_1')) {
      await Product.collection.dropIndex('sku_1');
      console.log('[products] Dropped legacy unique index sku_1');
    }
  } catch (e) {
    // ignore
  }
});

module.exports = { Product };
