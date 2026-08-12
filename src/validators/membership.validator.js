// src/validators/membership.validator.js
const { body, param, query, validationResult } = require('express-validator');
const { UserSubscription } = require('../models');

// Sprint 10 Part 1 - Membership Admin Center. Chỉ kiểm KIỂU/DANH SÁCH HỢP LỆ;
// mọi quy tắc nghiệp vụ (đổi gói, gia hạn, huỷ...) nằm ở membership.service -
// cùng nguyên tắc với rule.validator / faq.validator.
const TIME_FILTERS = ['today', 'yesterday', 'last_7_days', 'last_30_days', 'this_month', 'last_month', 'this_year', 'custom'];
const STATUSES = Object.values(UserSubscription.STATUS);
const BILLING_CYCLES = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];
const SORTS = ['newest', 'oldest', 'updated', 'start_date', 'end_date', 'amount'];

const dashboardFilters = [
    query('period')
        .optional({ values: 'falsy' })
        .isIn(TIME_FILTERS).withMessage(`period must be one of: ${TIME_FILTERS.join(', ')}`),
    query('from')
        .optional({ values: 'falsy' })
        .isISO8601().withMessage('from must be a valid date (YYYY-MM-DD)'),
    query('to')
        .optional({ values: 'falsy' })
        .isISO8601().withMessage('to must be a valid date (YYYY-MM-DD)')
];

const listSubscriptions = [
    query('page')
        .optional({ values: 'falsy' })
        .isInt({ min: 1 }).withMessage('Page must be a positive integer').toInt(),
    query('limit')
        .optional({ values: 'falsy' })
        .isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100').toInt(),
    query('search')
        .optional().isString().isLength({ max: 120 }).withMessage('Search term is too long').trim(),
    query('status')
        .optional({ values: 'falsy' })
        .isIn(STATUSES).withMessage(`status must be one of: ${STATUSES.join(', ')}`),
    query('planId')
        .optional({ values: 'falsy' })
        .isInt({ min: 1 }).withMessage('Invalid plan filter').toInt(),
    query('billingCycle')
        .optional({ values: 'falsy' })
        .isIn(BILLING_CYCLES).withMessage(`billingCycle must be one of: ${BILLING_CYCLES.join(', ')}`),
    query('dateFrom')
        .optional({ values: 'falsy' })
        .isISO8601().withMessage('dateFrom must be a valid date (YYYY-MM-DD)'),
    query('dateTo')
        .optional({ values: 'falsy' })
        .isISO8601().withMessage('dateTo must be a valid date (YYYY-MM-DD)'),
    query('sort')
        .optional({ values: 'falsy' })
        .isIn(SORTS).withMessage(`sort must be one of: ${SORTS.join(', ')}`)
];

// Sprint 10 Part 2 - Analytics & Reporting.
// Trang thống kê dùng CHUNG Time Filter với Dashboard vận hành, nên dùng lại
// nguyên mảng dashboardFilters thay vì khai báo lại period/from/to lần hai.
const analyticsFilters = dashboardFilters;

const EXPORT_FORMATS = ['csv', 'xlsx'];

// Export "tôn trọng search/filters/sorting/khoảng ngày" nên nhận đúng bộ tham
// số của bảng quản trị - dùng lại listSubscriptions và chỉ thêm `format`.
const exportSubscriptions = [
    query('format')
        .optional({ values: 'falsy' })
        .isIn(EXPORT_FORMATS).withMessage(`format must be one of: ${EXPORT_FORMATS.join(', ')}`),
    ...listSubscriptions
];

const subscriptionIdParam = [
    param('id')
        .notEmpty().withMessage('Subscription id is required')
        .isString().isLength({ max: 100 }).withMessage('Invalid subscription id')
];

const changePlanRules = [
    body('planId')
        .exists({ values: 'falsy' }).withMessage('A membership plan is required.')
        .bail()
        .isInt({ min: 1 }).withMessage('Invalid membership plan.')
        .toInt()
];

// plan_id chỉ là con trỏ tới membership_plans - service vẫn tra lại trong DB
// nên validator ở đây chỉ lo về kiểu dữ liệu, không quyết định quyền lợi.
const createCheckoutSessionRules = [
    body('plan_id')
        .exists({ values: 'falsy' }).withMessage('A membership plan is required.')
        .bail()
        .isInt({ min: 1 }).withMessage('Invalid membership plan.')
        .toInt(),
    body('periods')
        .optional({ values: 'falsy' })
        .isInt({ min: 1 }).withMessage('Invalid billing duration.')
        .toInt()
];

const successRules = [
    query('session_id')
        .exists({ values: 'falsy' }).withMessage('Missing payment reference.')
        .bail()
        .isString()
        .matches(/^cs_[A-Za-z0-9_]+$/).withMessage('Invalid payment reference.')
];

function handleValidation(req, res, next) {
    const errors = validationResult(req);
    if (errors.isEmpty()) return next();

    const message = errors.array()[0].msg;
    if (req.originalUrl.startsWith('/api')) {
        return res.status(400).json({ success: false, message });
    }
    return res.redirect(`/membership?error=invalid_request&reason=${encodeURIComponent(message)}`);
}

module.exports = {
    createCheckoutSessionRules,
    successRules,
    dashboardFilters,
    listSubscriptions,
    analyticsFilters,
    exportSubscriptions,
    subscriptionIdParam,
    changePlanRules,
    handleValidation
};
