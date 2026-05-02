const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/supplierController');

const router = express.Router();

router.get('/', requireAuth, requireRole('admin', 'counter'), ctrl.list);
router.post('/', requireAuth, requireRole('admin', 'counter'), ctrl.create);
router.patch('/:id/review', requireAuth, requireRole('admin'), ctrl.review);
router.patch('/:id', requireAuth, requireRole('admin', 'counter'), ctrl.update);
router.delete('/:id', requireAuth, requireRole('admin', 'counter'), ctrl.remove);

module.exports = router;
