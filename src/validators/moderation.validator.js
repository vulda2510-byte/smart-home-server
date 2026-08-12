'use strict';
const { body, param, query, validationResult } = require('express-validator');
const registry = require('../services/moderationRegistry');
const queueService = require('../services/moderationQueue.service');
const { LifecycleEvent } = require('../models');
const { SORT_FIELD_KEYS, SORT_DIRECTIONS, PAGINATION_LIMITS } = require('../dtos/moderation');

/**
 * Validator của Moderation Center (Epic 1, Sprint C Phần 2, hợp đồng hoá ở 2.5).
 *
 * PHÂN VAI RÕ RÀNG - hai tầng, không chồng lên nhau:
 *
 *      validator  kiểm tra HÌNH DẠNG và giá trị có nằm trong danh sách hợp lệ
 *                 không -> lỗi 400 với tên trường cụ thể.
 *      filter.dto CHUẨN HOÁ thành đối tượng bộ lọc đã đóng băng, và từ chối
 *                 những trường được KHAI BÁO nhưng chưa phục vụ được (search,
 *                 sort=title, sort=updatedAt).
 *
 * Validator KHÔNG quyết định người gọi được xem module nào - đó là việc của
 * moderation.service.resolveScope, giữ nguyên tắc "một quy tắc chỉ có một nơi
 * quyết định" đã dùng ở setting/announcement validator.
 *
 * Danh sách hợp lệ đọc THẲNG từ sổ đăng ký và từ vựng đã đóng băng của Sprint B,
 * không chép tay lại.
 */

const ENTITY_TYPES = registry.entityTypes();
const QUEUE_KEYS = queueService.QUEUE_KEYS;
const CATEGORIES = Object.values(LifecycleEvent.CATEGORIES);
const LIFECYCLE_STATES = LifecycleEvent.LIFECYCLE_STATE_VALUES;
const EVENT_TYPES = LifecycleEvent.EVENT_VALUES;

/**
 * Mọi giá trị trong danh sách phân tách bởi dấu phẩy đều phải hợp lệ.
 *
 * Cố ý KHÔNG lọc bỏ giá trị lạ rồi đi tiếp: '?entity_type=recipe,bogus' mà âm
 * thầm thành 'recipe' sẽ khiến người gọi tin rằng họ đã lọc hai module.
 */
function everyValueIn(allowed) {
  return value => {
    const raw = Array.isArray(value) ? value : String(value).split(',');
    const cleaned = raw.map(v => String(v).trim()).filter(Boolean);
    return cleaned.length > 0 && cleaned.every(v => allowed.includes(v));
  };
}

const pagination = [
  query('page')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('page must be a positive integer').toInt(),
  query('limit')
    .optional({ values: 'falsy' })
    .isInt({ min: PAGINATION_LIMITS.MIN, max: PAGINATION_LIMITS.MAX })
    .withMessage(`limit must be between ${PAGINATION_LIMITS.MIN} and ${PAGINATION_LIMITS.MAX}`)
    .toInt()
];

const sorting = [
  query('sort')
    .optional({ values: 'falsy' })
    .isIn(SORT_FIELD_KEYS).withMessage(`sort must be one of: ${SORT_FIELD_KEYS.join(', ')}`),
  query('order')
    .optional({ values: 'falsy' })
    .isIn(SORT_DIRECTIONS).withMessage(`order must be one of: ${SORT_DIRECTIONS.join(', ')}`)
];

const dateRange = [
  query('from').optional({ values: 'falsy' }).isISO8601().withMessage('from must be a date'),
  query('to').optional({ values: 'falsy' }).isISO8601().withMessage('to must be a date')
];

/** MỘT bộ lọc dùng chung cho MỌI endpoint - không endpoint nào có bộ riêng. */
const moderationFilters = [
  ...pagination,
  ...sorting,
  ...dateRange,
  query('entity_type')
    .optional({ values: 'falsy' })
    .custom(everyValueIn(ENTITY_TYPES))
    .withMessage(`entity_type must be one of: ${ENTITY_TYPES.join(', ')}`),
  query('lifecycle_state')
    .optional({ values: 'falsy' })
    .custom(everyValueIn(LIFECYCLE_STATES))
    .withMessage(`lifecycle_state must be one of: ${LIFECYCLE_STATES.join(', ')}`),
  query('category')
    .optional({ values: 'falsy' })
    .custom(everyValueIn(CATEGORIES))
    .withMessage(`category must be one of: ${CATEGORIES.join(', ')}`),
  query('event_type')
    .optional({ values: 'falsy' })
    .custom(everyValueIn(EVENT_TYPES))
    .withMessage('event_type contains an unknown lifecycle event'),
  query('actor')
    .optional({ values: 'falsy' })
    .isString().isLength({ max: 100 }).withMessage('Invalid actor')
];

const queueKeyParam = [
  param('queue')
    .isString().isLength({ max: 60 }).withMessage('Invalid queue name')
];

/**
 * Thân yêu cầu hàng loạt (Sprint C Phần 5).
 *
 * CHỈ kiểm tra HÌNH DẠNG: có action, có mảng items, kích thước hợp lệ. Việc
 * "hành động này có tồn tại không", "module này có thực thi được không", "người
 * gọi có quyền không" là của bulk service - validator giữ đúng vai trò cũ và
 * không trở thành nơi thứ hai quyết định cùng một quy tắc.
 */
const bulkBody = [
  body('action')
    .exists().withMessage('action is required')
    .isString().isLength({ max: 40 }).withMessage('Invalid action'),
  body('items')
    .isArray({ min: 1, max: 100 })
    .withMessage('items must be an array of 1 to 100 entries')
];

const timelineParams = [
  param('entityType')
    .isIn(ENTITY_TYPES).withMessage(`entityType must be one of: ${ENTITY_TYPES.join(', ')}`),
  param('entityId')
    .notEmpty().withMessage('entityId is required')
    .isString().isLength({ max: 100 }).withMessage('Invalid entityId')
];

/**
 * Tham số THÔ cho filter.dto.
 *
 * Đặt ở validator chứ không ở controller: quy đổi tên tham số ('entity_type' ->
 * 'entityType') là một phần của hợp đồng đầu vào. Controller chỉ chuyển tiếp.
 *
 * `search` được chuyển tiếp NGUYÊN VẸN dù chưa hỗ trợ - để filter.dto từ chối
 * kèm lý do, thay vì biến mất ở đây mà không ai biết.
 */
function rawFilters(req) {
  return {
    page: req.query.page,
    limit: req.query.limit,
    sort: req.query.sort,
    order: req.query.order,
    entityType: req.query.entity_type,
    lifecycleState: req.query.lifecycle_state,
    eventCategory: req.query.category,
    eventType: req.query.event_type,
    actor: req.query.actor,
    from: req.query.from,
    to: req.query.to,
    search: req.query.search
  };
}

// Giống setting/announcement/recipe validator: API trả JSON, trang web render lỗi.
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
  moderationFilters,
  bulkBody,
  queueKeyParam,
  timelineParams,
  rawFilters,
  handleValidation,
  QUEUE_KEYS
};
