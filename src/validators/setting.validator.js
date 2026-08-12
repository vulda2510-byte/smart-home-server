'use strict';
const { body, param, query, validationResult } = require('express-validator');

/**
 * Chi kiem tra su hien dien / kieu du lieu THO o day. Type-specific (range,
 * regex, allowed_values, required theo tung setting) la trach nhiem RIENG
 * cua setting.service - validator khong biet gi ve dinh nghia tung setting,
 * neu khong se co hai noi cung quyet dinh mot quy tac (giong announcement).
 */

const listSettings = [
    query('page')
        .optional({ values: 'falsy' })
        .isInt({ min: 1 }).withMessage('Page must be a positive integer').toInt(),
    query('limit')
        .optional({ values: 'falsy' })
        .isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50').toInt(),
    query('search')
        .optional().isString().isLength({ max: 120 }).withMessage('Search term is too long').trim(),
    query('category')
        .optional({ values: 'falsy' })
        .isString().isLength({ max: 100 }).withMessage('Invalid category'),
    query('group')
        .optional({ values: 'falsy' })
        .isString().isLength({ max: 100 }).withMessage('Invalid group'),
    query('scope')
        .optional({ values: 'falsy' })
        .isString().isLength({ max: 100 }).withMessage('Invalid scope')
];

const settingKeyParam = [
    param('key')
        .notEmpty().withMessage('Setting key is required')
        .isString().isLength({ max: 150 }).withMessage('Invalid setting key')
];

const updateSetting = [
    body('value')
        .exists({ checkNull: false }).withMessage('value is required'),
    body('reason')
        .optional({ values: 'falsy' })
        .isString().isLength({ max: 500 }).withMessage('Reason must not exceed 500 characters')
];

// Giong announcement/recipe/tip validator: API tra JSON, trang web render loi.
function handleValidation(req, res, next) {
    const errors = validationResult(req);
    if (errors.isEmpty()) return next();

    const message = errors.array()[0].msg;
    if (req.originalUrl.startsWith('/api')) {
        return res.status(400).json({ success: false, message });
    }
    return res.status(400).render('error', {
        title: 'Invalid Request - James Thew',
        message
    });
}

module.exports = {
    listSettings,
    settingKeyParam,
    updateSetting,
    handleValidation
};
