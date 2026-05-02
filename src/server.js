require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const { connectDB } = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const vehicleRoutes = require('./routes/vehicleRoutes');
const tripRoutes = require('./routes/tripRoutes');
const productRoutes = require('./routes/productRoutes');
const intakeRoutes = require('./routes/intakeRoutes');
const customerRoutes = require('./routes/customerRoutes');
const counterSaleRoutes = require('./routes/counterSaleRoutes');
const stockAdjustmentRoutes = require('./routes/stockAdjustmentRoutes');
const supplierRoutes = require('./routes/supplierRoutes');
const adminRoutes = require('./routes/adminRoutes');
const { requireAuth, requireRole } = require('./middleware/auth');

const app = express();
const PORT = process.env.PORT || 5000;

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((o) => o.trim());

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error(`CORS: origin ${origin} not allowed`));
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: '2mb' }));
app.use(morgan('dev'));

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/products', productRoutes);
app.use('/api/intakes', intakeRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/counter-sales', counterSaleRoutes);
app.use('/api/stock-adjustments', stockAdjustmentRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/admin', adminRoutes);

// Example role-protected stubs — extend per module later
app.get('/api/admin/ping', requireAuth, requireRole('admin'), (req, res) =>
  res.json({ ok: true, scope: 'admin', user: req.user.toSafeJSON() }),
);
app.get('/api/counter/ping', requireAuth, requireRole('counter', 'admin'), (req, res) =>
  res.json({ ok: true, scope: 'counter', user: req.user.toSafeJSON() }),
);
app.get('/api/delivery/ping', requireAuth, requireRole('delivery', 'admin'), (req, res) =>
  res.json({ ok: true, scope: 'delivery', user: req.user.toSafeJSON() }),
);

// 404 + error handlers
app.use((req, res) => res.status(404).json({ message: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', err);
  res.status(500).json({ message: err.message || 'Server error' });
});

(async () => {
  try {
    await connectDB(process.env.MONGODB_URI);
    app.listen(PORT, () => console.log(`[server] listening on http://localhost:${PORT}`));
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
})();
