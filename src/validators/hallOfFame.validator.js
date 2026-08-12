'use strict';
const { body, param, query, validationResult } = require('express-validator');
const { ContestWinner } = require('../models');

/**
 * Chỉ kiểm tra KIỂU và ĐỘ DÀI.
 *
 * Mọi quy tắc nghiệp vụ - ai được sửa, cột nào được sửa, thu hồi rồi có publish
 * được không - đều nằm ở hallOfFame.service. Validator KHÔNG biết gì về vai trò
 * người dùng, nếu không sẽ có hai nơi cùng quyết định một quy tắc.
 *
 * Đáng chú ý: contest_id / user_id / submission_id / rank CỐ Ý không có mặt ở
 * đây. Chúng không phải "trường bị chặn" mà là trường KHÔNG TỒN TẠI với module
 * này - service cũng bỏ qua chúng, nên gửi lên cũng vô hiệu.
 */
const VISIBILITY = ['public', 'hidden', 'revoked'];
const SORTS = ['showcase', 'newest', 'oldest', 'rank'];

const listHallOfFame = [
  query('page')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Page must be a positive integer').toInt(),
  query('limit')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50').toInt(),
  query('search')
    .optional().isString().isLength({ max: 120 }).withMessage('Search term is too long').trim(),
  query('rank')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 10 }).withMessage('Rank filter is invalid'),
  query('year')
    .optional({ values: 'falsy' })
    .isInt({ min: 2000, max: 2100 }).withMessage('Year filter is invalid'),
  query('category')
    .optional().isString().isLength({ max: 120 }).withMessage('Category filter is invalid').trim(),
  query('contestId')
    .optional().isString().isLength({ max: 100 }).withMessage('Contest filter is invalid').trim(),
  query('featured')
    .optional({ values: 'falsy' })
    .isIn(['true', 'false']).withMessage('featured must be true or false'),
  query('visibility')
    .optional({ values: 'falsy' })
    .isIn(VISIBILITY).withMessage(`visibility must be one of: ${VISIBILITY.join(', ')}`),
  query('sort')
    .optional({ values: 'falsy' })
    .isIn(SORTS).withMessage(`sort must be one of: ${SORTS.join(', ')}`)
];

// Chỉ các cột trưng bày. Danh sách cột được sửa lấy từ model
// (ContestWinner.HALL_OF_FAME_EDITABLE) nên validator và service không lệch nhau.
const updateHallOfFame = [
  body('prize')
    .optional({ nullable: true })
    .isString().withMessage('Prize must be a string')
    .isLength({ max: 255 }).withMessage('Prize must not exceed 255 characters'),
  body('award_description')
    .optional({ nullable: true })
    .isString().withMessage('Award description must be a string')
    .isLength({ max: 20000 }).withMessage('Award description is too long'),
  body('story')
    .optional({ nullable: true })
    .isString().withMessage('Story must be a string')
    .isLength({ max: 20000 }).withMessage('Story is too long'),
  body('display_image')
    .optional({ nullable: true })
    .isString().withMessage('Display image must be a string')
    .isLength({ max: 500 }).withMessage('Display image path is too long'),
  body('display_order')
    .optional({ values: 'falsy' })
    .isInt({ min: -9999, max: 9999 }).withMessage('Display order must be a whole number'),
  body('is_featured')
    .optional().isBoolean().withMessage('is_featured must be true or false'),
  body('is_public')
    .optional().isBoolean().withMessage('is_public must be true or false'),
  // Chỉ admin gọi được các route này (service chặn), nên cờ email chỉ cần
  // kiểm tra kiểu ở đây.
  body('sendEmail')
    .optional().isBoolean().withMessage('sendEmail must be true or false')
];

const revokeHallOfFame = [
  body('reason')
    .optional({ values: 'falsy' })
    .isString().withMessage('Reason must be a string')
    .isLength({ max: 20000 }).withMessage('Reason is too long'),
  body('sendEmail')
    .optional().isBoolean().withMessage('sendEmail must be true or false')
];

const actionOptions = [
  body('sendEmail')
    .optional().isBoolean().withMessage('sendEmail must be true or false')
];

const hallOfFameIdParam = [
  param('id')
    .notEmpty().withMessage('Hall of Fame id is required')
    .isString()
    .isLength({ max: 100 }).withMessage('Invalid Hall of Fame id')
];

// Giống recipe/tip/contest/announcement validator: API trả JSON, trang web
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
  listHallOfFame,
  updateHallOfFame,
  revokeHallOfFame,
  actionOptions,
  hallOfFameIdParam,
  handleValidation,
  EDITABLE_FIELDS: ContestWinner.HALL_OF_FAME_EDITABLE
};
