'use strict';
const { body, param, query, validationResult } = require('express-validator');
const { Contest, Announcement } = require('../models');

// Danh sách hợp lệ lấy từ model để validator, service và view không lệch nhau.
const PUBLISH_STATUSES = Object.values(Contest.PUBLISH_STATUS);
const STATUSES = Object.values(Contest.STATUS);
const TYPES = Contest.TYPES;
const SCALES = Contest.SCALES;
const SORT_OPTIONS = ['newest', 'oldest', 'closing_soon', 'recently_updated'];
// Kênh gửi Contest Winner Announcement - lấy từ model Announcement (Sprint 6)
// để không có danh sách kênh thứ hai ghi cứng ở module Contest.
const ANNOUNCEMENT_CHANNELS = Object.values(Announcement.CHANNELS);

// Ngày nhận cả 'YYYY-MM-DD' (từ <input type="date">) lẫn ISO đầy đủ.
const isDateLike = value => !Number.isNaN(new Date(value).getTime());

const contestFields = (required) => {
  const titleChain = body('title');
  const requiredTitle = required
    ? titleChain.notEmpty().withMessage('Title is required').bail()
    : titleChain.optional({ values: 'falsy' });

  return [
    requiredTitle
      .isString().withMessage('Title must be a string')
      .isLength({ max: 255 }).withMessage('Title must not exceed 255 characters'),
    // slug không bắt buộc: service tự sinh từ title nếu thiếu.
    body('slug')
      .optional({ values: 'falsy' })
      .isString().withMessage('Slug must be a string')
      .isLength({ max: 255 }).withMessage('Slug must not exceed 255 characters'),
    body('description')
      .optional()
      .isString().withMessage('Description must be a string')
      .isLength({ max: 20000 }).withMessage('Description must not exceed 20000 characters'),
    body('rules')
      .optional()
      .isString().withMessage('Rules must be a string')
      .isLength({ max: 20000 }).withMessage('Rules must not exceed 20000 characters'),
    body('prize_details')
      .optional()
      .isString().withMessage('Prize details must be a string')
      .isLength({ max: 20000 }).withMessage('Prize details must not exceed 20000 characters'),
    body('type')
      .optional({ values: 'falsy' })
      .isIn(TYPES).withMessage(`Type must be one of: ${TYPES.join(', ')}`),
    body('scale')
      .optional({ values: 'falsy' })
      .isIn(SCALES).withMessage(`Scale must be one of: ${SCALES.join(', ')}`),
    body('status')
      .optional({ values: 'falsy' })
      .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
    body('publish_status')
      .optional({ values: 'falsy' })
      .isIn(PUBLISH_STATUSES).withMessage(`Publish status must be one of: ${PUBLISH_STATUSES.join(', ')}`),
    body('start_date')
      .optional({ values: 'falsy' })
      .custom(isDateLike).withMessage('Start date is not a valid date'),
    body('end_date')
      .optional({ values: 'falsy' })
      .custom(isDateLike).withMessage('End date is not a valid date'),
    body('location')
      .optional({ values: 'falsy' })
      .isString()
      .isLength({ max: 255 }).withMessage('Location must not exceed 255 characters'),
    body('thumbnail_url')
      .optional({ values: 'falsy' })
      .isString().withMessage('Thumbnail URL must be a string')
      .isLength({ max: 255 }).withMessage('Thumbnail URL must not exceed 255 characters'),
    // is_featured được validate kiểu, nhưng service mới là nơi quyết định có
    // ghi hay không (chỉ admin).
    body('is_featured')
      .optional()
      .isBoolean().withMessage('is_featured must be true or false'),

    // Danh mục: chỉ kiểm tra kiểu; sự tồn tại của từng id do service đối chiếu
    // với bảng categories trong CÙNG transaction.
    body('categories')
      .optional()
      .isArray({ max: 10 }).withMessage('Categories must be a list of at most 10 items'),
    body('categories.*')
      .optional()
      .isString().withMessage('Each category must be an id')
      .isLength({ max: 100 }).withMessage('Invalid category id')
  ];
};

const createContest = contestFields(true);
const updateContest = contestFields(false);

// Chặn tham số phân trang / sắp xếp rác trước khi xuống repository.
// Lưu ý: publish_status chỉ được TIẾP NHẬN ở đây; quyền dùng nó do
// contestService.buildScope() quyết định (chỉ admin mới xem được bản nháp).
const listContests = [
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
  query('publish_status')
    .optional({ values: 'falsy' })
    .isIn(PUBLISH_STATUSES).withMessage(`Publish status must be one of: ${PUBLISH_STATUSES.join(', ')}`),
  query('type')
    .optional({ values: 'falsy' })
    .isIn(TYPES).withMessage(`Type must be one of: ${TYPES.join(', ')}`),
  query('scale')
    .optional({ values: 'falsy' })
    .isIn(SCALES).withMessage(`Scale must be one of: ${SCALES.join(', ')}`),
  query('is_featured')
    .optional({ values: 'falsy' })
    .isIn(['true', 'false']).withMessage('is_featured must be true or false')
];

/**
 * Bộ lọc RIÊNG của trang quản trị: mở rộng listContests bằng hai tham số mà
 * trang công khai không có (cuộc thi bị khoá, và chủ cuộc thi).
 * Quyền dùng chúng do contestService.findAllForAdmin quyết định.
 */
const listContestsForAdmin = [
  ...listContests,
  query('is_banned')
    .optional({ values: 'falsy' })
    .isIn(['true', 'false']).withMessage('is_banned must be true or false'),
  query('owner')
    .optional()
    .isString()
    .isLength({ max: 120 }).withMessage('Owner filter is too long')
    .trim()
];

// Khoá / mở khoá. `banned` để trống nghĩa là ĐẢO trạng thái - giữ nguyên hành
// vi của endpoint đã phát hành từ trước.
const banContest = [
  body('banned')
    .optional()
    .isBoolean().withMessage('banned must be true or false'),
  body('reason')
    .optional({ values: 'falsy' })
    .isString().withMessage('Reason must be a string')
    .isLength({ max: 2000 }).withMessage('Reason must not exceed 2000 characters')
];

const BULK_ACTIONS = ['publish', 'unpublish', 'feature', 'ban', 'delete'];

const bulkContestAction = [
  body('action')
    .notEmpty().withMessage('Action is required').bail()
    .isIn(BULK_ACTIONS).withMessage(`Action must be one of: ${BULK_ACTIONS.join(', ')}`),
  body('ids')
    .isArray({ min: 1, max: 100 }).withMessage('Select between 1 and 100 contests'),
  body('ids.*')
    .isString().withMessage('Each id must be a string')
    .isLength({ max: 100 }).withMessage('Invalid contest id'),
  body('reason')
    .optional({ values: 'falsy' })
    .isString().withMessage('Reason must be a string')
    .isLength({ max: 2000 }).withMessage('Reason must not exceed 2000 characters')
];

// --- Chấm giải (Sprint 5) ---
// Chỉ kiểm tra KIỂU ở đây. Mọi quy tắc nghiệp vụ (cuộc thi đã đóng chưa, bài
// dự thi đã duyệt chưa, hạng có bị trùng không) đều nằm ở contestService.
const RANKS = [1, 2, 3];

const winnerRankParam = [
  param('rank')
    .notEmpty().withMessage('Rank is required').bail()
    .isInt().withMessage('Rank must be a number').bail()
    .toInt()
    .isIn(RANKS).withMessage(`Rank must be one of: ${RANKS.join(', ')}`)
];

const setWinner = [
  body('submission_id')
    .notEmpty().withMessage('Submission is required').bail()
    .isString().withMessage('Submission id must be a string')
    .isLength({ max: 100 }).withMessage('Invalid submission id'),
  body('prize')
    .optional({ values: 'falsy' })
    .isString().withMessage('Prize must be a string')
    .isLength({ max: 255 }).withMessage('Prize must not exceed 255 characters')
];

// Phát hành Contest Winner Announcement (Sprint 5 completion pass). Chỉ kiểm
// tra KIỂU ở đây; "email chỉ khi admin bật" đã tự đúng vì thiếu trường này thì
// service mặc định về kênh 'website' (xem announcement.service.publish()).
const publishWinnerAnnouncement = [
  body('channel')
    .optional({ values: 'falsy' })
    .isIn(ANNOUNCEMENT_CHANNELS).withMessage(`Channel must be one of: ${ANNOUNCEMENT_CHANNELS.join(', ')}`)
];

const contestIdParam = [
  param('id')
    .notEmpty().withMessage('Contest id is required')
    .isString()
];

// Giống recipe/tip validator: API trả JSON, trang web thì render lỗi.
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
  createContest,
  updateContest,
  listContests,
  listContestsForAdmin,
  banContest,
  bulkContestAction,
  winnerRankParam,
  setWinner,
  publishWinnerAnnouncement,
  contestIdParam,
  handleValidation
};
