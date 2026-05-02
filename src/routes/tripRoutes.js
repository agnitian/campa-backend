const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/tripController');

const router = express.Router();

router.get('/', requireAuth, requireRole('admin', 'delivery'), ctrl.list);
router.get('/fleet', requireAuth, requireRole('admin', 'delivery'), ctrl.fleet);
router.get('/:id', requireAuth, requireRole('admin', 'delivery'), ctrl.get);
router.post('/', requireAuth, requireRole('admin', 'delivery'), ctrl.create);
router.patch('/:id', requireAuth, requireRole('admin', 'delivery'), ctrl.update);
router.patch('/:id/status', requireAuth, requireRole('admin', 'delivery'), ctrl.updateStatus);
router.patch('/:id/return', requireAuth, requireRole('admin', 'delivery'), ctrl.submitReturn);
router.patch('/:id/return/review', requireAuth, requireRole('admin'), ctrl.reviewReturn);
router.post('/:id/sales', requireAuth, requireRole('admin', 'delivery'), ctrl.addSale);
router.patch('/:id/sales/:saleId', requireAuth, requireRole('admin', 'delivery'), ctrl.updateSale);
router.delete('/:id/sales/:saleId', requireAuth, requireRole('admin', 'delivery'), ctrl.removeSale);
router.delete('/:id', requireAuth, requireRole('admin', 'delivery'), ctrl.remove);

module.exports = router;
