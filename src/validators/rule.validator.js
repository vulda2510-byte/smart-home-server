'use strict';
const { body, param, query, validationResult } = require('express-validator');
const { Rule } = require('../models');

/**
 * Chỉ kiểm tra KIỂU, ĐỘ DÀI và DANH SÁCH HỢP LỆ.
 *
 * Mọi quy tắc nghiệp vụ - mục mới xuống cuối nhóm nào, đổi nhóm thì cấp lại số
 * thứ tự ra sao, ai được xuất bản - đều nằm ở rule.service. Validator không biết
 * vai trò người gọi, nếu không sẽ có hai nơi cùng quyết định một quy tắc.
 *
 * Danh sách nhóm lấy từ model, nên thêm một nhóm mới không phải sửa file này.
 */
const TYPES = Rule.TYPE_VALUES;
const SORTS = ['order', 'newest', 'oldest', 'updated', 'title'];
const BULK_ACTIONS = ['publish', 'unpublish', 'delete'];

const listRules = [
  query('page')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Page must be a positive integer').toInt(),
  query('limit')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100').toInt(),
  query('search')
    .optional().isString().isLength({ max: 120 }).withMessage('Search term is too long').trim(),
  query('type')
    .optional({ values: 'falsy' })
    .isIn(TYPES).withMessage(`Rule type must be one of: ${TYPES.join(', ')}`),
  query('category')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).withMessage('Category is too long').trim(),
  query('published')
    .optional({ values: 'falsy' })
    .isIn(['0', '1']).withMessage('Published filter must be 0 or 1'),
  query('dateFrom')
    .optional({ values: 'falsy' })
    .isISO8601().withMessage('dateFrom must be a valid date (YYYY-MM-DD)'),
  query('dateTo')
    .optional({ values: 'falsy' })
    .isISO8601().withMessage('dateTo must be a valid date (YYYY-MM-DD)'),
  query('sort')
    .optional({ values: 'falsy' })
    .isIn(SORTS).withMessage(`Sort must be one of: ${SORTS.join(', ')}`)
];

/** Bộ lọc của TRANG CÔNG KHAI - chỉ có tìm kiếm và danh mục. */
const publicRuleFilters = [
  query('search')
    .optional().isString().isLength({ max: 120 }).withMessage('Search term is too long').trim(),
  query('category')
    .optional().isString().isLength({ max: 100 }).withMessage('Category is too long').trim()
];

const createRule = [
  body('type')
    .notEmpty().withMessage('Please choose a rule type')
    .isIn(TYPES).withMessage(`Rule type must be one of: ${TYPES.join(', ')}`),
  body('title')
    .notEmpty().withMessage('Please enter a title')
    .isString()
    .isLength({ min: 3, max: 255 }).withMessage('Title must be between 3 and 255 characters')
    .trim(),
  body('content')
    .notEmpty().withMessage('Please enter the rule content')
    .isString()
    .isLength({ min: 10, max: 50000 })
    .withMessage('Content must be between 10 and 50000 characters'),
  body('category')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).withMessage('Category is too long').trim(),
  body('displayOrder')
    .optional({ values: 'falsy' })
    .isInt({ min: 0 }).withMessage('Display order must be a positive number'),
  body('published')
    .optional()
    .isBoolean().withMessage('Published must be true or false')
];

/**
 * Sửa: MỌI trường đều optional.
 *
 * Trang quản trị gửi PATCH chỉ với những gì thay đổi, nên bắt buộc trường ở đây
 * sẽ chặn cả những lần sửa hợp lệ. Việc "sửa thì giá trị mới vẫn phải hợp lệ" do
 * service kiểm (buildPayload với partial = true).
 */
const updateRule = [
  body('type')
    .optional({ values: 'falsy' })
    .isIn(TYPES).withMessage(`Rule type must be one of: ${TYPES.join(', ')}`),
  body('title')
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ min: 3, max: 255 }).withMessage('Title must be between 3 and 255 characters')
    .trim(),
  body('content')
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ min: 10, max: 50000 })
    .withMessage('Content must be between 10 and 50000 characters'),
  body('category')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).withMessage('Category is too long').trim(),
  body('displayOrder')
    .optional({ values: 'falsy' })
    .isInt({ min: 0 }).withMessage('Display order must be a positive number'),
  body('published')
    .optional()
    .isBoolean().withMessage('Published must be true or false')
];

const setPublished = [
  body('published')
    .exists().withMessage('Published state is required')
    .isBoolean().withMessage('Published must be true or false')
];

const bulkAction = [
  body('action')
    .notEmpty().withMessage('Action is required')
    .isIn(BULK_ACTIONS).withMessage(`Action must be one of: ${BULK_ACTIONS.join(', ')}`),
  body('ids')
    .isArray({ min: 1 }).withMessage('Select at least one rule'),
  body('ids.*')
    .isString().isLength({ max: 100 }).withMessage('Invalid rule id')
];

const reorderRules = [
  body('ids')
    .isArray({ min: 1 }).withMessage('Send the rule order to save'),
  body('ids.*')
    .isString().isLength({ max: 100 }).withMessage('Invalid rule id')
];

const ruleIdParam = [
  param('id')
    .notEmpty().withMessage('Rule id is required')
    .isString()
    .isLength({ max: 100 }).withMessage('Invalid rule id')
];

// Giống recipe/tip/contest/feedback/contact validator: API trả JSON, trang web
// render trang lỗi.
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
  listRules,
  publicRuleFilters,
  createRule,
  updateRule,
  setPublished,
  bulkAction,
  reorderRules,
  ruleIdParam,
  handleValidation,
  TYPES
};
