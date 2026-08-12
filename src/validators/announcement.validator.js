'use strict';
const { body, param, query, validationResult } = require('express-validator');
const { Announcement } = require('../models');

/**
 * Chỉ kiểm tra KIỂU và ĐỘ DÀI ở đây.
 *
 * Mọi quy tắc nghiệp vụ - ai được gửi loại nào, hạn mức ngày/tuần, ai được
 * chọn kênh Email - đều nằm ở announcement.service. Validator không được biết
 * gì về gói thành viên, nếu không sẽ có hai nơi cùng quyết định một quy tắc.
 *
 * Danh sách hợp lệ lấy từ model để validator, service và view không lệch nhau.
 */
const TYPES = Object.values(Announcement.TYPES);
const STATUSES = Object.values(Announcement.STATUS);
const CHANNELS = Object.values(Announcement.CHANNELS);
const AUDIENCES = Object.values(Announcement.AUDIENCE);
const SORT_OPTIONS = ['newest', 'oldest'];

const createAnnouncement = [
  body('title')
    .notEmpty().withMessage('Title is required').bail()
    .isString().withMessage('Title must be a string')
    .isLength({ max: 255 }).withMessage('Title must not exceed 255 characters'),
  body('content')
    .notEmpty().withMessage('Content is required').bail()
    .isString().withMessage('Content must be a string')
    .isLength({ max: 20000 }).withMessage('Content must not exceed 20000 characters'),
  body('type')
    .notEmpty().withMessage('Type is required').bail()
    .isIn(TYPES).withMessage(`Type must be one of: ${TYPES.join(', ')}`),
  // Kênh được TIẾP NHẬN ở đây; quyền dùng 'email' do service quyết định.
  body('channel')
    .optional({ values: 'falsy' })
    .isIn(CHANNELS).withMessage(`Channel must be one of: ${CHANNELS.join(', ')}`),
  body('audience')
    .optional({ values: 'falsy' })
    .isIn(AUDIENCES).withMessage(`Audience must be one of: ${AUDIENCES.join(', ')}`),
  body('audience_role')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 50 }).withMessage('Audience role is invalid'),
  body('source_type')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 50 }).withMessage('Source type is invalid'),
  body('source_id')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).withMessage('Source id is invalid'),
  body('publish')
    .optional()
    .isBoolean().withMessage('publish must be true or false')
];

const listAnnouncements = [
  query('page')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Page must be a positive integer').toInt(),
  query('limit')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50').toInt(),
  query('search')
    .optional().isString().isLength({ max: 120 }).withMessage('Search term is too long').trim(),
  query('type')
    .optional({ values: 'falsy' })
    .isIn(TYPES).withMessage(`Type must be one of: ${TYPES.join(', ')}`),
  query('status')
    .optional({ values: 'falsy' })
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  query('channel')
    .optional({ values: 'falsy' })
    .isIn(CHANNELS).withMessage(`Channel must be one of: ${CHANNELS.join(', ')}`),
  query('source')
    .optional({ values: 'falsy' })
    .isIn(['manual', 'automatic']).withMessage('Source must be manual or automatic'),
  query('sort')
    .optional({ values: 'falsy' })
    .isIn(SORT_OPTIONS).withMessage(`Sort must be one of: ${SORT_OPTIONS.join(', ')}`)
];

// Hộp thư cá nhân: chỉ ba tab theo đề bài (New/Unread, Read, tất cả).
const listInbox = [
  query('tab')
    .optional({ values: 'falsy' })
    .isIn(['unread', 'read', 'all']).withMessage('Tab must be unread, read or all'),
  query('type')
    .optional({ values: 'falsy' })
    .isIn(TYPES).withMessage(`Type must be one of: ${TYPES.join(', ')}`),
  query('page')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Page must be a positive integer').toInt(),
  query('limit')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50').toInt()
];

const reviewAnnouncement = [
  body('reason')
    .optional({ values: 'falsy' })
    .isString().withMessage('Reason must be a string')
    .isLength({ max: 2000 }).withMessage('Reason must not exceed 2000 characters'),
  body('channel')
    .optional({ values: 'falsy' })
    .isIn(CHANNELS).withMessage(`Channel must be one of: ${CHANNELS.join(', ')}`)
];

const updateSettings = [
  body('allowWebsite')
    .optional()
    .isBoolean().withMessage('allowWebsite must be true or false'),
  body('allowEmail')
    .optional()
    .isBoolean().withMessage('allowEmail must be true or false')
];

const announcementIdParam = [
  param('id')
    .notEmpty().withMessage('Announcement id is required')
    .isString()
    .isLength({ max: 100 }).withMessage('Invalid announcement id')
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
  createAnnouncement,
  listAnnouncements,
  listInbox,
  reviewAnnouncement,
  updateSettings,
  announcementIdParam,
  handleValidation
};
