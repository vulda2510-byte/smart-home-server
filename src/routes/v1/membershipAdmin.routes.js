// src/routes/v1/membershipAdmin.routes.js
// API JSON của Membership Admin Center (Sprint 10 Part 1).
// Route cho các TRANG nằm ở admin.routes.js. Chỉ API VẬN HÀNH - không có API
// thống kê/biểu đồ/export (thuộc Part 2).
const express = require('express');
const membershipController = require('../../controllers/membership.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachMembershipAdminAccess } = require('../../middlewares/membershipAdminAccess.middleware');
const {
    dashboardFilters,
    listSubscriptions,
    subscriptionIdParam,
    changePlanRules,
    handleValidation
} = require('../../validators/membership.validator');

const router = express.Router();

// Toàn bộ Membership Admin Center chỉ dành cho admin - không có nhánh công
// khai nào như Rule/FAQ, nên chặn thẳng ở đây thay vì để lộ "optional auth".
router.use(requireAuthApi, attachMembershipAdminAccess);

router.get('/admin/dashboard', dashboardFilters, handleValidation, membershipController.getDashboardKpis);
router.get('/admin/subscriptions', listSubscriptions, handleValidation, membershipController.getAllSubscriptionsForAdmin);

router.get('/admin/subscriptions/:id', subscriptionIdParam, handleValidation, membershipController.getSubscriptionDetail);
router.patch('/admin/subscriptions/:id/plan', subscriptionIdParam, changePlanRules, handleValidation,
    membershipController.changeSubscriptionPlan);
router.post('/admin/subscriptions/:id/renew', subscriptionIdParam, handleValidation,
    membershipController.manualRenewSubscription);
router.post('/admin/subscriptions/:id/cancel', subscriptionIdParam, handleValidation,
    membershipController.cancelSubscriptionByAdmin);

module.exports = router;
