'use strict';
const { body, param, query, validationResult } = require('express-validator');
const { FAQ, FaqQuestion, Rule } = require('../models');

/**
 * Chỉ kiểm tra KIỂU, ĐỘ DÀI và DANH SÁCH HỢP LỆ.
 *
 * Mọi quy tắc nghiệp vụ - ngưỡng gộp trùng, có được xuất bản khi thiếu câu trả
 * lời không, trạng thái nào đi tới trạng thái nào - đều nằm ở faq.service và
 * faqQuestion.service. Validator không biết vai trò người gọi, nếu không sẽ có
 * hai nơi cùng quyết định một quy tắc.
 *
 * Danh sách danh mục / trạng thái lấy từ model, nên thêm một danh mục mới không
 * phải sửa file này.
 */
const CATEGORIES = FAQ.CATEGORY_VALUES;
const FAQ_STATUSES = FAQ.STATUS_VALUES;
const QUESTION_STATUSES = FaqQuestion.STATUS_VALUES;
const RULE_TYPES = Rule.TYPE_VALUES;
const FAQ_SORTS = ['recent', 'oldest', 'popular', 'helpful', 'title'];
const QUESTION_SORTS = ['newest', 'oldest', 'most_asked', 'updated'];
const FAQ_BULK = ['publish', 'archive', 'delete'];
const QUESTION_BULK = ['resolve', 'archive', 'delete'];

// ==================================================================
// A. TRANG CÔNG KHAI
// ==================================================================

const publicFaqFilters = [
  query('search')
    .optional().isString().isLength({ max: 120 }).withMessage('Search term is too long').trim(),
  query('category')
    .optional().isString().isLength({ max: 100 }).withMessage('Category is too long').trim(),
  query('page')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Page must be a positive integer').toInt(),
  query('limit')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50').toInt(),
  query('sort')
    .optional({ values: 'falsy' })
    .isIn(FAQ_SORTS).withMessage(`Sort must be one of: ${FAQ_SORTS.join(', ')}`)
];

/** Bầu Helpful - chỉ còn Yes/No, không còn thang điểm. */
const voteHelpful = [
  body('helpful')
    .exists().withMessage('Tell us whether this answer was helpful')
    .isBoolean().withMessage('Helpful must be true or false')
];

// ==================================================================
// B. GỬI CÂU HỎI
// ==================================================================

/**
 * Các trường guest_* để `optional`: người đã đăng nhập không gửi chúng, và
 * service BỎ QUA chúng hoàn toàn. Việc "khách bắt buộc điền tên và email" là quy
 * tắc nghiệp vụ nên nó được kiểm ở service, nơi biết người gửi là ai.
 */
const createQuestion = [
  body('title')
    .notEmpty().withMessage('Please enter a title for your question')
    .isString()
    .isLength({ min: 5, max: 255 }).withMessage('Title must be between 5 and 255 characters')
    .trim(),
  body('question')
    .notEmpty().withMessage('Please enter your question')
    .isString()
    .isLength({ min: 10, max: 5000 })
    .withMessage('Question must be between 10 and 5000 characters'),
  body('category')
    .optional({ values: 'falsy' })
    .isIn(CATEGORIES).withMessage('Unknown question category'),

  body('guestName')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 150 }).withMessage('Name must not exceed 150 characters').trim(),
  body('guestEmail')
    .optional({ values: 'falsy' })
    .isEmail().withMessage('Please enter a valid email address')
    .isLength({ max: 255 }).withMessage('Email is too long'),

  body('captchaToken')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 500 }).withMessage('Invalid anti-spam token'),
  body('captchaAnswer')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 20 }).withMessage('Invalid anti-spam answer').trim()
];

const listOwnQuestions = [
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
    .isIn(QUESTION_STATUSES).withMessage(`Status must be one of: ${QUESTION_STATUSES.join(', ')}`),
  query('category')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).trim()
];

// ==================================================================
// C. QUẢN TRỊ - FAQ
// ==================================================================

const listFaqs = [
  query('page')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Page must be a positive integer').toInt(),
  query('limit')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100').toInt(),
  query('search')
    .optional().isString().isLength({ max: 120 }).withMessage('Search term is too long').trim(),
  query('category')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).trim(),
  query('status')
    .optional({ values: 'falsy' })
    .isIn(FAQ_STATUSES).withMessage(`Status must be one of: ${FAQ_STATUSES.join(', ')}`),
  query('ruleType')
    .optional({ values: 'falsy' })
    .isIn(RULE_TYPES).withMessage(`Rule type must be one of: ${RULE_TYPES.join(', ')}`),
  query('dateFrom')
    .optional({ values: 'falsy' })
    .isISO8601().withMessage('dateFrom must be a valid date (YYYY-MM-DD)'),
  query('dateTo')
    .optional({ values: 'falsy' })
    .isISO8601().withMessage('dateTo must be a valid date (YYYY-MM-DD)'),
  query('sort')
    .optional({ values: 'falsy' })
    .isIn(FAQ_SORTS).withMessage(`Sort must be one of: ${FAQ_SORTS.join(', ')}`)
];

const createFaq = [
  body('title')
    .notEmpty().withMessage('Please enter a title')
    .isString()
    .isLength({ min: 5, max: 255 }).withMessage('Title must be between 5 and 255 characters')
    .trim(),
  body('question')
    .notEmpty().withMessage('Please enter the question')
    .isString()
    .isLength({ min: 10, max: 5000 }).withMessage('Question must be between 10 and 5000 characters'),
  // Câu trả lời KHÔNG bắt buộc: bản nháp được phép lưu dở dang. Quy tắc "phải có
  // câu trả lời trước khi xuất bản" nằm ở service.
  body('answer')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 50000 }).withMessage('Answer is too long'),
  body('category')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).trim(),
  body('relatedRuleType')
    .optional({ values: 'falsy' })
    .isIn(RULE_TYPES).withMessage(`Related rule type must be one of: ${RULE_TYPES.join(', ')}`),
  body('status')
    .optional({ values: 'falsy' })
    .isIn(FAQ_STATUSES).withMessage(`Status must be one of: ${FAQ_STATUSES.join(', ')}`)
];

/** Sửa: MỌI trường đều optional - trang quản trị chỉ gửi những gì thay đổi. */
const updateFaq = [
  body('title')
    .optional({ values: 'falsy' })
    .isString().isLength({ min: 5, max: 255 })
    .withMessage('Title must be between 5 and 255 characters').trim(),
  body('question')
    .optional({ values: 'falsy' })
    .isString().isLength({ min: 10, max: 5000 })
    .withMessage('Question must be between 10 and 5000 characters'),
  body('answer')
    .optional({ nullable: true })
    .isString().isLength({ max: 50000 }).withMessage('Answer is too long'),
  body('category')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).trim(),
  body('relatedRuleType')
    .optional({ nullable: true, checkFalsy: false })
    .custom(value => value === null || value === '' || RULE_TYPES.includes(value))
    .withMessage(`Related rule type must be one of: ${RULE_TYPES.join(', ')}`)
];

const changeFaqStatus = [
  body('status')
    .notEmpty().withMessage('Status is required')
    .isIn(FAQ_STATUSES).withMessage(`Status must be one of: ${FAQ_STATUSES.join(', ')}`)
];

const faqBulkAction = [
  body('action')
    .notEmpty().withMessage('Action is required')
    .isIn(FAQ_BULK).withMessage(`Action must be one of: ${FAQ_BULK.join(', ')}`),
  body('ids')
    .isArray({ min: 1 }).withMessage('Select at least one FAQ'),
  body('ids.*')
    .isString().isLength({ max: 100 }).withMessage('Invalid FAQ id')
];

// ==================================================================
// D. QUẢN TRỊ - QUESTION QUEUE
// ==================================================================

const listQuestions = [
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
    .isIn(QUESTION_STATUSES).withMessage(`Status must be one of: ${QUESTION_STATUSES.join(', ')}`),
  query('category')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).trim(),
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
    .isIn(QUESTION_SORTS).withMessage(`Sort must be one of: ${QUESTION_SORTS.join(', ')}`)
];

const changeQuestionStatus = [
  body('status')
    .notEmpty().withMessage('Status is required')
    .isIn(QUESTION_STATUSES).withMessage(`Status must be one of: ${QUESTION_STATUSES.join(', ')}`)
];

const saveQuestionNote = [
  body('note')
    .optional({ nullable: true })
    .isString().isLength({ max: 20000 }).withMessage('Note is too long')
];

const mergeQuestions = [
  body('targetId')
    .notEmpty().withMessage('Choose the question to merge into')
    .isString().isLength({ max: 100 }).withMessage('Invalid question id')
];

const convertQuestion = [
  body('answer')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 50000 }).withMessage('Answer is too long')
];

const questionBulkAction = [
  body('action')
    .notEmpty().withMessage('Action is required')
    .isIn(QUESTION_BULK).withMessage(`Action must be one of: ${QUESTION_BULK.join(', ')}`),
  body('ids')
    .isArray({ min: 1 }).withMessage('Select at least one question'),
  body('ids.*')
    .isString().isLength({ max: 100 }).withMessage('Invalid question id')
];

const updateSettings = [
  body('duplicateThreshold')
    .optional({ values: 'falsy' })
    .isInt({ min: 2, max: 1000 }).withMessage('The duplicate threshold must be between 2 and 1000'),
  body('autoDraftEnabled')
    .optional()
    .isBoolean().withMessage('Automatic draft must be true or false'),
  body('autoDraftAnswer')
    .optional({ values: 'falsy' })
    .isString().isLength({ min: 5, max: 5000 })
    .withMessage('The automatic draft answer must be between 5 and 5000 characters')
];

// ==================================================================
// E. CHUNG
// ==================================================================

const idParam = [
  param('id')
    .notEmpty().withMessage('Id is required')
    .isString()
    .isLength({ max: 100 }).withMessage('Invalid id')
];

// Giống mọi validator khác của dự án: API trả JSON, trang web render trang lỗi.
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
  publicFaqFilters,
  voteHelpful,
  createQuestion,
  listOwnQuestions,
  listFaqs,
  createFaq,
  updateFaq,
  changeFaqStatus,
  faqBulkAction,
  listQuestions,
  changeQuestionStatus,
  saveQuestionNote,
  mergeQuestions,
  convertQuestion,
  questionBulkAction,
  updateSettings,
  idParam,
  handleValidation,
  CATEGORIES,
  FAQ_STATUSES,
  QUESTION_STATUSES
};
