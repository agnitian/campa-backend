const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/productController');

const router = express.Router();

router.get('/', requireAuth, requireRole('admin', 'counter', 'delivery'), ctrl.list);
router.post('/', requireAuth, requireRole('admin'), ctrl.create);
router.patch('/:id', requireAuth, requireRole('admin'), ctrl.update);
router.patch('/:id/stock', requireAuth, requireRole('admin', 'counter'), ctrl.adjustStock);
router.delete('/:id', requireAuth, requireRole('admin'), ctrl.remove);

module.exports = router;
