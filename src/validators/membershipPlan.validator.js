// src/validators/membershipPlan.validator.js
//
// Sprint 10 Part 3 - Membership Plans. Chỉ kiểm KIỂU và DANH SÁCH HỢP LỆ.
// Mọi luật nghiệp vụ (trùng slug, gói còn người dùng, phát hành thiếu thông
// tin...) nằm ở membershipPlan.service - validator không quyết định thay.

const { body, param, query } = require('express-validator');
const { MembershipPlan } = require('../models');
const { handleValidation } = require('./membership.validator');

const VISIBILITIES = Object.values(MembershipPlan.VISIBILITY);
const BILLING_CYCLES = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];
const SORTS = ['order', 'name', 'price_asc', 'price_desc', 'updated'];

const listPlans = [
    query('search').optional().isString().isLength({ max: 120 }).trim(),
    query('visibility').optional({ values: 'falsy' })
        .isIn(VISIBILITIES).withMessage(`visibility must be one of: ${VISIBILITIES.join(', ')}`),
    query('billingCycle').optional({ values: 'falsy' })
        .isIn(BILLING_CYCLES).withMessage(`billingCycle must be one of: ${BILLING_CYCLES.join(', ')}`),
    query('sort').optional({ values: 'falsy' })
        .isIn(SORTS).withMessage(`sort must be one of: ${SORTS.join(', ')}`),
    query('withArchived').optional({ values: 'falsy' }).isBoolean().toBoolean()
];

const planIdParam = [
    param('id').isInt({ min: 1 }).withMessage('Invalid plan id').toInt()
];

const benefitIdParam = [
    param('benefitId').isString().isLength({ min: 1, max: 100 }).withMessage('Invalid benefit id')
];

// Giá/chu kỳ/hiển thị chỉ được kiểm KIỂU ở đây; ngưỡng nghiệp vụ (âm, >100%,
// gói mặc định...) do service quyết định để một luật không nằm ở hai nơi.
const planBody = [
    body('name').optional().isString().isLength({ min: 1, max: 50 })
        .withMessage('Plan name must be 1-50 characters').trim(),
    body('slug').optional().isString().isLength({ max: 80 }).trim(),
    body('shortDescription').optional().isString().isLength({ max: 255 }).trim(),
    body('fullDescription').optional().isString().isLength({ max: 5000 }).trim(),
    body('badge').optional().isString().isLength({ max: 50 }).trim(),
    body('ribbon').optional().isString().isLength({ max: 50 }).trim(),
    body('icon').optional().isString().isLength({ max: 80 }).trim(),
    body('themeColor').optional().isString().isLength({ max: 20 }).trim(),
    body('displayOrder').optional({ values: 'falsy' }).isInt({ min: 0 }).toInt(),
    body('price').optional({ values: 'null' }).isFloat().withMessage('Price must be a number'),
    body('yearlyPrice').optional({ values: 'falsy' }).isFloat().withMessage('Yearly price must be a number'),
    body('currency').optional().isString().isLength({ max: 10 }).trim(),
    body('billingCycle').optional({ values: 'falsy' })
        .isIn(BILLING_CYCLES).withMessage(`billingCycle must be one of: ${BILLING_CYCLES.join(', ')}`),
    body('trialDays').optional({ values: 'falsy' }).isInt().withMessage('Trial days must be a whole number'),
    body('renewalDiscount').optional({ values: 'falsy' }).isFloat().withMessage('Renewal discount must be a number'),
    body('visibility').optional({ values: 'falsy' })
        .isIn(VISIBILITIES).withMessage(`visibility must be one of: ${VISIBILITIES.join(', ')}`),
    body('stripeProductId').optional().isString().isLength({ max: 120 }).trim(),
    body('stripePriceId').optional().isString().isLength({ max: 120 }).trim(),
    body('reason').optional().isString().isLength({ max: 500 }).trim()
];

const createPlanRules = [
    body('name').exists({ values: 'falsy' }).withMessage('Plan name is required.').bail(),
    body('price').exists({ values: 'null' }).withMessage('Price is required.').bail(),
    ...planBody
];

const visibilityRules = [
    body('visibility').exists({ values: 'falsy' }).withMessage('Visibility is required.')
        .bail().isIn(VISIBILITIES).withMessage(`visibility must be one of: ${VISIBILITIES.join(', ')}`)
];

const benefitRules = [
    body('title').optional().isString().isLength({ max: 150 }).trim(),
    body('description').optional().isString().isLength({ max: 500 }).trim(),
    body('icon').optional().isString().isLength({ max: 80 }).trim(),
    body('displayOrder').optional({ values: 'falsy' }).isInt({ min: 0 }).toInt(),
    body('isVisible').optional().isBoolean().toBoolean()
];

const createBenefitRules = [
    body('title').exists({ values: 'falsy' }).withMessage('Benefit title is required.').bail(),
    ...benefitRules
];

const reorderRules = [
    body('order').isArray({ min: 1 }).withMessage('An ordered list of benefit ids is required.')
];

const featureValuesRules = [
    body('values').exists().withMessage('Feature values are required.')
        .bail().isObject().withMessage('Feature values must be an object.')
];

module.exports = {
    listPlans,
    planIdParam,
    benefitIdParam,
    createPlanRules,
    planBody,
    visibilityRules,
    createBenefitRules,
    benefitRules,
    reorderRules,
    featureValuesRules,
    // Dùng lại NGUYÊN VẸN handleValidation của membership.validator - không có
    // bản sao thứ hai của cùng một hàm xử lý lỗi.
    handleValidation
};
