'use strict';
const { body, param, query, validationResult } = require('express-validator');
const { Tip } = require('../models');

// Danh sách hợp lệ lấy từ model để validator, service và view không lệch nhau.
const STATUSES = Object.values(Tip.STATUS);
const SORT_OPTIONS = ['newest', 'oldest', 'featured'];

// Giới hạn độ dài bám đúng kiểu cột trong DB để lỗi được báo 400 thay vì vỡ ở
// tầng MySQL.
const createTip = [
  body('title')
    .notEmpty().withMessage('Title is required')
    .isString().withMessage('Title must be a string')
    .isLength({ max: 255 }).withMessage('Title must not exceed 255 characters'),
  // slug không bắt buộc: service tự sinh từ title nếu thiếu.
  body('slug')
    .optional({ values: 'falsy' })
    .isString().withMessage('Slug must be a string')
    .isLength({ max: 255 }).withMessage('Slug must not exceed 255 characters'),
  body('content')
    .notEmpty().withMessage('Content is required')
    .bail()
    .isString().withMessage('Content must be a string')
    .isLength({ max: 20000 }).withMessage('Content must not exceed 20000 characters'),
  body('thumbnail_url')
    .optional({ values: 'falsy' })
    .isString().withMessage('Thumbnail URL must be a string')
    .isLength({ max: 255 }).withMessage('Thumbnail URL must not exceed 255 characters'),
  body('status')
    .optional({ values: 'falsy' })
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  // is_featured vẫn được validate kiểu, nhưng service mới là nơi quyết định có
  // ghi hay không (chỉ admin).
  body('is_featured')
    .optional()
    .isBoolean().withMessage('is_featured must be true or false')
];

/**
 * Ràng buộc danh mục.
 * Nếu client KHÔNG gửi khoá `categories` thì rule không chạy và service cũng bỏ
 * qua - nhờ vậy update từng phần (vd chỉ đổi tiêu đề) không xoá mất danh mục.
 * Sự tồn tại của từng id do service đối chiếu lại với bảng categories trong
 * cùng transaction.
 */
const tipCategoryRules = [
  body('categories')
    .optional()
    .isArray({ max: 10 }).withMessage('Categories must be a list of at most 10 items'),
  body('categories.*')
    .optional()
    .isString().withMessage('Each category must be an id')
    .isLength({ max: 100 }).withMessage('Invalid category id')
];

const updateTip = [
  body('title')
    .optional({ values: 'falsy' })
    .isString().withMessage('Title must be a string')
    .isLength({ max: 255 }).withMessage('Title must not exceed 255 characters'),
  body('slug')
    .optional({ values: 'falsy' })
    .isString().withMessage('Slug must be a string')
    .isLength({ max: 255 }).withMessage('Slug must not exceed 255 characters'),
  body('content')
    .optional({ values: 'falsy' })
    .isString().withMessage('Content must be a string')
    .isLength({ max: 20000 }).withMessage('Content must not exceed 20000 characters'),
  body('thumbnail_url')
    .optional({ values: 'falsy' })
    .isString().withMessage('Thumbnail URL must be a string')
    .isLength({ max: 255 }).withMessage('Thumbnail URL must not exceed 255 characters'),
  body('status')
    .optional({ values: 'falsy' })
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  body('is_featured')
    .optional()
    .isBoolean().withMessage('is_featured must be true or false')
];

// Chặn tham số phân trang / sắp xếp rác trước khi xuống repository.
// Lưu ý: `status` chỉ được TIẾP NHẬN ở đây; quyền dùng nó do
// tipService.buildScope() quyết định (chỉ admin mới xem được bản nháp).
const listTips = [
  query('page')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Page must be a positive integer')
    .toInt(),
  query('limit')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50')
    .toInt(),
  query('search')
    .optional()
    .isString()
    .isLength({ max: 120 }).withMessage('Search term is too long')
    .trim(),
  query('category')
    .optional()
    .isString()
    .isLength({ max: 120 }).withMessage('Category filter is invalid')
    .trim(),
  query('sort')
    .optional({ values: 'falsy' })
    .isIn(SORT_OPTIONS).withMessage(`Sort must be one of: ${SORT_OPTIONS.join(', ')}`),
  query('status')
    .optional({ values: 'falsy' })
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  query('featured')
    .optional({ values: 'falsy' })
    .isIn(['true', 'false']).withMessage('featured must be true or false')
];

const tipIdParam = [
  param('id')
    .notEmpty().withMessage('Tip id is required')
    .isString()
];

// Giống recipe.validator: API trả JSON, trang web thì render lỗi.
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
  createTip: [...createTip, ...tipCategoryRules],
  updateTip: [...updateTip, ...tipCategoryRules],
  listTips,
  tipIdParam,
  handleValidation
};
