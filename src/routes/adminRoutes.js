const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/adminController');

const router = express.Router();

router.use(requireAuth, requireRole('admin'));

router.get('/recent-activity', ctrl.recentActivity);
router.get('/analytics', ctrl.analytics);
router.get('/overview', ctrl.overview);
router.get('/audit/customers', ctrl.customerAudit);
router.get('/reports/summary', ctrl.reportsSummary);
router.get('/reports/:range/pdf', ctrl.reportPdf);

module.exports = router;
