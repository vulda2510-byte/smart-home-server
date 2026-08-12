'use strict';
const { body, param, query, validationResult } = require('express-validator');
const { ContestSubmission } = require('../models');

// Danh sách hợp lệ lấy từ model để validator, service và view không lệch nhau.
const STATUSES = Object.values(ContestSubmission.STATUS);
const SORT_OPTIONS = ['newest', 'oldest'];

// Giới hạn độ dài bám đúng kiểu cột trong DB để lỗi được báo 400 thay vì vỡ ở
// tầng MySQL.
const entryFields = (required) => {
  const titleChain = body('title');
  const title = required
    ? titleChain.notEmpty().withMessage('Entry title is required').bail()
    : titleChain.optional({ values: 'falsy' });

  return [
    title
      .isString().withMessage('Title must be a string')
      .isLength({ max: 255 }).withMessage('Title must not exceed 255 characters'),
    body('content')
      .optional()
      .isString().withMessage('Content must be a string')
      .isLength({ max: 20000 }).withMessage('Content must not exceed 20000 characters'),
    body('image_url')
      .optional({ values: 'falsy' })
      .isString().withMessage('Image URL must be a string')
      .isLength({ max: 500 }).withMessage('Image URL must not exceed 500 characters'),
    // status được validate kiểu, nhưng service mới là nơi quyết định có ghi hay
    // không (chỉ admin).
    body('status')
      .optional({ values: 'falsy' })
      .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`)
  ];
};

const createSubmission = entryFields(true);
const updateSubmission = entryFields(false);

// Chỉ dùng cho endpoint duyệt bài của admin.
const moderateSubmission = [
  body('status')
    .notEmpty().withMessage('Status is required')
    .bail()
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`)
];

// Chặn tham số phân trang / sắp xếp rác trước khi xuống repository.
// Lưu ý: status chỉ được TIẾP NHẬN ở đây; quyền dùng nó do
// contestSubmissionService.buildScope() quyết định (chỉ admin).
const listSubmissions = [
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
  query('contest_id')
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 100 }).withMessage('Invalid contest id'),
  query('contest_title')
    .optional()
    .isString()
    .isLength({ max: 120 }).withMessage('Contest filter is too long')
    .trim(),
  query('user_id')
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 100 }).withMessage('Invalid user id'),
  query('status')
    .optional({ values: 'falsy' })
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  query('sort')
    .optional({ values: 'falsy' })
    .isIn(SORT_OPTIONS).withMessage(`Sort must be one of: ${SORT_OPTIONS.join(', ')}`)
];

const submissionIdParam = [
  param('id')
    .notEmpty().withMessage('Entry id is required')
    .isString()
];

// Giống recipe/tip/contest validator: API trả JSON, trang web thì render lỗi.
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
  createSubmission,
  updateSubmission,
  moderateSubmission,
  listSubmissions,
  submissionIdParam,
  handleValidation
};
