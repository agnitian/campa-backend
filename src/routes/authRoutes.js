const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  adminLogin,
  pinLogin,
  me,
  changePassword,
  adminResetPin,
  listPinUsers,
  listStaff,
  createStaff,
  updateStaff,
  deleteStaff,
} = require('../controllers/authController');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Throttle login endpoints — 10 attempts / 5 minutes per IP
const loginLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many login attempts. Please try again later.' },
});

// Login
router.post('/admin/login', loginLimiter, adminLogin);
router.post('/pin/login', loginLimiter, pinLogin);

// Session
router.get('/me', requireAuth, me);

// Admin password self-service
router.post('/change-password', requireAuth, requireRole('admin'), changePassword);

// Admin override — reset a counter/delivery user's PIN
router.get('/admin/pin-users', requireAuth, requireRole('admin'), listPinUsers);
router.post('/admin/reset-pin', requireAuth, requireRole('admin'), adminResetPin);

// Admin staff CRUD (counter & delivery)
router.get('/admin/staff', requireAuth, requireRole('admin'), listStaff);
router.post('/admin/staff', requireAuth, requireRole('admin'), createStaff);
router.patch('/admin/staff/:id', requireAuth, requireRole('admin'), updateStaff);
router.delete('/admin/staff/:id', requireAuth, requireRole('admin'), deleteStaff);

module.exports = router;
