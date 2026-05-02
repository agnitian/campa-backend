const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/intakeController');

const router = express.Router();

router.get('/', requireAuth, requireRole('admin', 'counter'), ctrl.list);
router.post('/', requireAuth, requireRole('admin', 'counter'), ctrl.create);
router.patch('/:id/verify', requireAuth, requireRole('admin'), ctrl.verify);
router.patch('/:id/reject', requireAuth, requireRole('admin'), ctrl.reject);
router.delete('/:id', requireAuth, requireRole('admin'), ctrl.remove);

module.exports = router;
