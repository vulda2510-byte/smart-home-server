'use strict';
const { body, param, query, validationResult } = require('express-validator');
const { Feedback } = require('../models');

/**
 * Chỉ kiểm tra KIỂU, ĐỘ DÀI và DANH SÁCH HỢP LỆ.
 *
 * Mọi quy tắc nghiệp vụ - khách có phải trả lời thử thách không, 24 giờ tính từ
 * đâu, trạng thái nào đi tới trạng thái nào - đều nằm ở feedback.service.
 * Validator không biết vai trò người gửi, nếu không sẽ có hai nơi cùng quyết
 * định một quy tắc.
 *
 * Danh sách danh mục và trạng thái lấy từ model, nên thêm một danh mục mới
 * không phải sửa file này.
 */
const CATEGORIES = Feedback.CATEGORY_VALUES;
const STATUSES = Object.values(Feedback.STATUS);
const SORTS = ['newest', 'oldest', 'rating_high', 'rating_low', 'updated'];
const BULK_ACTIONS = ['archive', 'spam', 'delete'];

const listFeedback = [
  query('page')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Page must be a positive integer').toInt(),
  query('limit')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50').toInt(),
  query('search')
    .optional().isString().isLength({ max: 120 }).withMessage('Search term is too long').trim(),
  query('status')
    .optional({ values: 'falsy' })
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  query('rating')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 5 }).withMessage('Rating filter must be between 1 and 5'),
  query('category')
    .optional({ values: 'falsy' })
    .isIn(CATEGORIES).withMessage('Unknown feedback category'),
  query('sender')
    .optional({ values: 'falsy' })
    .isIn(['guest', 'member']).withMessage('Sender must be guest or member'),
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

/**
 * Gửi góp ý.
 *
 * Các trường guest_* để `optional`: người đã đăng nhập không gửi chúng, và
 * service BỎ QUA chúng hoàn toàn. Việc "khách bắt buộc điền tên và email" là
 * quy tắc nghiệp vụ nên nó được kiểm ở service, nơi biết người gửi là ai.
 */
const createFeedback = [
  body('rating')
    .notEmpty().withMessage('Please select a rating')
    .isInt({ min: 1, max: 5 }).withMessage('Rating must be between 1 and 5 stars'),
  body('category')
    .notEmpty().withMessage('Please choose a category')
    .isIn(CATEGORIES).withMessage('Unknown feedback category'),
  body('message')
    .notEmpty().withMessage('Please enter your feedback')
    .isString()
    .isLength({ min: 10, max: 20000 })
    .withMessage('Feedback must be between 10 and 20000 characters'),

  body('guestName')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 150 }).withMessage('Name must not exceed 150 characters').trim(),
  body('guestEmail')
    .optional({ values: 'falsy' })
    .isEmail().withMessage('Please enter a valid email address')
    .isLength({ max: 255 }).withMessage('Email is too long'),
  body('guestPhone')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 50 }).withMessage('Phone number is too long').trim(),

  body('captchaToken')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 500 }).withMessage('Invalid anti-spam token'),
  body('captchaAnswer')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 20 }).withMessage('Invalid anti-spam answer').trim(),

  body('sourceType')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 50 }).withMessage('Invalid source type').trim(),
  body('sourceId')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).withMessage('Invalid source id').trim(),
  body('pageUrl')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 500 }).withMessage('Page URL is too long').trim()
];

const changeStatus = [
  body('status')
    .notEmpty().withMessage('Status is required')
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`)
];

const replyFeedback = [
  body('message')
    .notEmpty().withMessage('The reply message cannot be empty')
    .isString()
    .isLength({ min: 1, max: 20000 }).withMessage('Reply is too long')
];

const saveNote = [
  body('note')
    .optional({ nullable: true })
    .isString().isLength({ max: 20000 }).withMessage('Note is too long')
];

const bulkAction = [
  body('action')
    .notEmpty().withMessage('Action is required')
    .isIn(BULK_ACTIONS).withMessage(`Action must be one of: ${BULK_ACTIONS.join(', ')}`),
  body('ids')
    .isArray({ min: 1 }).withMessage('Select at least one feedback entry'),
  body('ids.*')
    .isString().isLength({ max: 100 }).withMessage('Invalid feedback id')
];

const feedbackIdParam = [
  param('id')
    .notEmpty().withMessage('Feedback id is required')
    .isString()
    .isLength({ max: 100 }).withMessage('Invalid feedback id')
];

// Giống recipe/tip/contest/announcement/hallOfFame validator: API trả JSON,
// trang web render trang lỗi.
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
  listFeedback,
  createFeedback,
  changeStatus,
  replyFeedback,
  saveNote,
  bulkAction,
  feedbackIdParam,
  handleValidation,
  CATEGORIES,
  STATUSES
};
