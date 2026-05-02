const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/vehicleController');

const router = express.Router();

router.get('/', requireAuth, requireRole('admin', 'delivery'), ctrl.list);
router.post('/', requireAuth, requireRole('admin'), ctrl.create);
router.patch('/:id', requireAuth, requireRole('admin'), ctrl.update);
router.delete('/:id', requireAuth, requireRole('admin'), ctrl.remove);

module.exports = router;
