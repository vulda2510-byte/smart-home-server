// src/routes/v1/membershipPlan.routes.js
//
// API quản lý SẢN PHẨM gói (Sprint 10 Part 3).
//
// Tách khỏi membershipAdmin.routes.js (/admin/* - subscription) và
// membershipAnalytics.routes.js (/analytics/* - thống kê): ba khu vực, ba
// router, không endpoint nào kiêm hai nhiệm vụ.
const express = require('express');
const membershipPlanController = require('../../controllers/membershipPlan.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachMembershipAdminAccess } = require('../../middlewares/membershipAdminAccess.middleware');
const {
    listPlans, planIdParam, benefitIdParam,
    createPlanRules, planBody, visibilityRules,
    createBenefitRules, benefitRules, reorderRules, featureValuesRules,
    handleValidation
} = require('../../validators/membershipPlan.validator');

const router = express.Router();

// Toàn bộ khu quản lý gói chỉ dành cho admin - dùng lại đúng cổng quyền của
// Membership Admin Center.
router.use(requireAuthApi, attachMembershipAdminAccess);

// Ma trận tính năng đứng TRƯỚC '/plans/:id' vì 'feature-matrix' cũng khớp :id.
router.get('/plans/feature-matrix', membershipPlanController.getFeatureMatrix);
// 'preview' cũng đứng trước ':id' vì lý do tương tự.
router.post('/plans/preview', planBody, handleValidation, membershipPlanController.preview);

router.get('/plans', listPlans, handleValidation, membershipPlanController.list);
router.post('/plans', createPlanRules, handleValidation, membershipPlanController.create);

router.get('/plans/:id', planIdParam, handleValidation, membershipPlanController.getOne);
router.patch('/plans/:id', planIdParam, planBody, handleValidation, membershipPlanController.update);
router.patch('/plans/:id/visibility', planIdParam, visibilityRules, handleValidation,
    membershipPlanController.setVisibility);
router.post('/plans/:id/duplicate', planIdParam, handleValidation, membershipPlanController.duplicate);
router.post('/plans/:id/archive', planIdParam, handleValidation, membershipPlanController.archive);
router.post('/plans/:id/restore', planIdParam, handleValidation, membershipPlanController.restore);
// Nhật ký vòng đời (Epic 1, Sprint B Phần 3.6) - khác lịch sử sửa trường của gói.
router.get('/plans/:id/lifecycle', planIdParam, handleValidation,
    membershipPlanController.getLifecycleTimeline);

// ----- Quyền lợi -----
router.get('/plans/:id/benefits', planIdParam, handleValidation, membershipPlanController.listBenefits);
router.post('/plans/:id/benefits', planIdParam, createBenefitRules, handleValidation,
    membershipPlanController.createBenefit);
router.patch('/plans/:id/benefits/reorder', planIdParam, reorderRules, handleValidation,
    membershipPlanController.reorderBenefits);
router.patch('/plans/:id/benefits/:benefitId', planIdParam, benefitIdParam, benefitRules, handleValidation,
    membershipPlanController.updateBenefit);
router.delete('/plans/:id/benefits/:benefitId', planIdParam, benefitIdParam, handleValidation,
    membershipPlanController.deleteBenefit);

// ----- Ma trận tính năng của một gói -----
router.put('/plans/:id/features', planIdParam, featureValuesRules, handleValidation,
    membershipPlanController.setPlanFeatures);

module.exports = router;
