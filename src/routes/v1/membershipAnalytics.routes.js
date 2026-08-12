// src/routes/v1/membershipAnalytics.routes.js
//
// API THỐNG KÊ của Membership Admin Center (Sprint 10 Part 2) - CHỈ ĐỌC.
//
// Tách hẳn khỏi membershipAdmin.routes.js (API vận hành/CRUD): không endpoint
// nào được dùng chung cho cả hai mục đích, nên đổi phần thống kê không bao giờ
// đụng tới luồng quản lý subscription.
const express = require('express');
const membershipAnalyticsController = require('../../controllers/membershipAnalytics.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachMembershipAdminAccess } = require('../../middlewares/membershipAdminAccess.middleware');
const {
    analyticsFilters,
    exportSubscriptions,
    handleValidation
} = require('../../validators/membership.validator');

const router = express.Router();

// Toàn bộ khu thống kê chỉ dành cho admin - chặn ngay tại router, giống khu vận hành.
router.use(requireAuthApi, attachMembershipAdminAccess);

router.get('/analytics/dashboard', analyticsFilters, handleValidation,
    membershipAnalyticsController.getDashboard);
router.get('/analytics/metrics', analyticsFilters, handleValidation,
    membershipAnalyticsController.getMetrics);
router.get('/analytics/charts', analyticsFilters, handleValidation,
    membershipAnalyticsController.getCharts);
router.get('/analytics/overview', analyticsFilters, handleValidation,
    membershipAnalyticsController.getOverview);

router.get('/analytics/export', exportSubscriptions, handleValidation,
    membershipAnalyticsController.exportSubscriptions);

module.exports = router;
