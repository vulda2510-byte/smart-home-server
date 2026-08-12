'use strict';
const {
  CONTRACT_VERSION,
  freezeDeep,
  SORT_FIELDS,
  SORT_FIELD_KEYS,
  SUPPORTED_SORT_FIELDS,
  SORT_DIRECTIONS,
  DEFAULT_SORT,
  FILTER_FIELDS,
  FILTER_FIELD_KEYS
} = require('./contract');
const { clampLimit, clampPage } = require('./pagination.dto');

/**
 * HỢP ĐỒNG LỌC VÀ SẮP XẾP (Epic 1, Sprint C Phần 2.5, Nhiệm vụ 9 & 10).
 *
 * MỘT đối tượng bộ lọc cho MỌI hàng đợi. Trước Sprint 2.5 mỗi endpoint tự đọc
 * query string theo cách riêng; từ đây tất cả nhận đúng khuôn dưới đây và không
 * nơi nào còn đọc `req.query` nữa ngoài validator.
 *
 * MỘT ĐIỀU FILE NÀY CỐ Ý KHÔNG LÀM: im lặng bỏ qua thứ nó không phục vụ được.
 *
 * `search`, `sort=title` và `sort=updatedAt` đều KHÔNG phục vụ được từ
 * lifecycle_events - bảng đó không chứa một ký tự văn bản nào của thực thể và
 * cũng không có mốc sửa của thực thể. Có thể sắp xếp trong phạm vi một trang sau
 * khi bồi dữ liệu, nhưng như thế trang 2 sẽ không nối tiếp trang 1, và một danh
 * sách "đã sắp xếp" mà không liền mạch còn tệ hơn một danh sách chưa sắp xếp.
 *
 * Nên chúng được KHAI BÁO trong hợp đồng (giao diện nhìn thấy chúng tồn tại và
 * biết chúng chưa dùng được) và bị TỪ CHỐI bằng lỗi 400 có lý do rõ ràng.
 */

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

/** 'recipe,tip' hoặc ['recipe','tip'] -> ['recipe','tip'], đã bỏ giá trị lạ. */
function toList(value, allowed = null) {
  if (value === undefined || value === null || value === '') return [];
  const raw = Array.isArray(value) ? value : String(value).split(',');
  const cleaned = raw.map(v => String(v).trim()).filter(Boolean);
  return allowed ? cleaned.filter(v => allowed.includes(v)) : cleaned;
}

function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Chuẩn hoá phần sắp xếp.
 * Ném 400 khi trường được khai báo nhưng chưa phục vụ được - xem chú thích đầu file.
 */
function buildSort(rawField, rawDirection) {
  const field = rawField ? String(rawField).trim() : DEFAULT_SORT.field;
  const direction = (rawDirection ? String(rawDirection).trim() : DEFAULT_SORT.direction)
    .toLowerCase();

  if (!SORT_FIELD_KEYS.includes(field)) {
    throw badRequest(`sort must be one of: ${SORT_FIELD_KEYS.join(', ')}.`);
  }
  if (!SORT_DIRECTIONS.includes(direction)) {
    throw badRequest(`order must be one of: ${SORT_DIRECTIONS.join(', ')}.`);
  }

  const definition = SORT_FIELDS[field];
  if (!definition.supported) {
    throw badRequest(
      `sort by '${field}' is not available yet. ${definition.reason} ` +
      `Supported: ${SUPPORTED_SORT_FIELDS.join(', ')}.`
    );
  }

  return { field, direction };
}

/**
 * Chuẩn hoá TOÀN BỘ bộ lọc.
 *
 * `allowedEntityTypes` / `allowedStates` / ... do tầng gọi truyền vào từ sổ đăng
 * ký và từ vựng đã đóng băng của Sprint B, chứ không viết tay lại ở đây: viết
 * tay là cách chắc chắn nhất để hai nơi lệch nhau sau vài Sprint.
 */
function buildFilter(raw = {}, {
  allowedEntityTypes = null,
  allowedStates = null,
  allowedCategories = null,
  allowedEventTypes = null
} = {}) {
  if (raw.search !== undefined && raw.search !== null && String(raw.search).trim() !== '') {
    throw badRequest(
      `search is not available yet. ${FILTER_FIELDS.search.reason}`
    );
  }

  const from = toDate(raw.from);
  const to = toDate(raw.to);
  if (from && to && from > to) {
    throw badRequest('from must be earlier than to.');
  }

  return freezeDeep({
    contractVersion: CONTRACT_VERSION,
    entityTypes: toList(raw.entityType ?? raw.module, allowedEntityTypes),
    lifecycleStates: toList(raw.lifecycleState, allowedStates),
    eventCategories: toList(raw.eventCategory, allowedCategories),
    eventTypes: toList(raw.eventType, allowedEventTypes),
    actor: raw.actor ? String(raw.actor) : null,
    dateRange: { from: from || null, to: to || null },
    search: null,
    page: clampPage(raw.page),
    limit: clampLimit(raw.limit),
    sort: buildSort(raw.sort, raw.order)
  });
}

/** Bộ lọc rỗng - dùng khi tầng gọi không có query string nào. */
function emptyFilter(options = {}) {
  return buildFilter({}, options);
}

/**
 * Phần mô tả hợp đồng, để giao diện dựng thanh lọc mà không phải viết cứng danh
 * sách. Đây là DỮ LIỆU, không phải quy tắc.
 */
function describeFilterContract() {
  return freezeDeep({
    contractVersion: CONTRACT_VERSION,
    filters: FILTER_FIELD_KEYS.map(key => ({
      field: key,
      supported: FILTER_FIELDS[key].supported,
      multiple: !!FILTER_FIELDS[key].multiple,
      reason: FILTER_FIELDS[key].reason || null
    })),
    sort: {
      default: { field: DEFAULT_SORT.field, direction: DEFAULT_SORT.direction },
      directions: SORT_DIRECTIONS.slice(),
      fields: SORT_FIELD_KEYS.map(key => ({
        field: key,
        label: SORT_FIELDS[key].label,
        supported: SORT_FIELDS[key].supported,
        reason: SORT_FIELDS[key].reason || null
      }))
    }
  });
}

/** Bản rút gọn của bộ lọc để trả kèm phản hồi - giao diện soi lại mình đã hỏi gì. */
function echoFilter(filter) {
  return freezeDeep({
    entityTypes: filter.entityTypes.slice(),
    lifecycleStates: filter.lifecycleStates.slice(),
    eventCategories: filter.eventCategories.slice(),
    eventTypes: filter.eventTypes.slice(),
    actor: filter.actor,
    dateRange: {
      from: filter.dateRange.from ? filter.dateRange.from.toISOString() : null,
      to: filter.dateRange.to ? filter.dateRange.to.toISOString() : null
    },
    search: filter.search
  });
}

module.exports = {
  buildFilter,
  emptyFilter,
  buildSort,
  echoFilter,
  describeFilterContract,
  toList
};
