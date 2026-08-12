'use strict';

/**
 * HỢP ĐỒNG DỮ LIỆU CỦA MODERATION CENTER (Epic 1, Sprint C Phần 2.5).
 *
 * File này giữ những thứ mà MỌI DTO khác dùng chung: số phiên bản hợp đồng,
 * bảng trường sắp xếp, bảng trường lọc, và hàm đóng băng.
 *
 * VÌ SAO ĐÓNG BĂNG TRƯỚC KHI CÓ GIAO DIỆN:
 * Sprint C Phần 2 dựng xong phần đọc nhưng mỗi endpoint tự quyết định hình dạng
 * trả về. Khi giao diện ra đời, mỗi lần đổi một tên trường sẽ là một lần sửa cả
 * hai phía. Đóng băng ở đây, lúc CHƯA có người tiêu thụ nào, là lần duy nhất
 * việc đó còn miễn phí.
 *
 * QUY TẮC KHÔNG ĐƯỢC PHÁ:
 *
 *   1. KHÔNG BAO GIỜ BỎ TRƯỜNG. Trường không có dữ liệu thì trả `null`, mảng
 *      rỗng, hoặc `false` - tuyệt đối không biến mất. Giao diện đọc một trường
 *      lúc có lúc không sẽ phải tự đoán, và nó sẽ đoán sai.
 *   2. DTO là BẤT BIẾN. Mọi đối tượng ra khỏi tầng này đều đã bị đóng băng sâu,
 *      nên không tầng nào ở trên có thể lặng lẽ vá thêm một trường rồi coi đó
 *      là hợp đồng.
 *   3. THÊM TRƯỜNG thì giữ nguyên CONTRACT_VERSION. ĐỔI TÊN hoặc ĐỔI NGHĨA một
 *      trường thì phải tăng số phiên bản - cùng quy ước với `event_version` mà
 *      Sprint B đã đặt cho lifecycle_events.
 */

const CONTRACT_VERSION = 1;

/**
 * Đóng băng SÂU.
 *
 * Object.freeze thường chỉ khoá tầng ngoài cùng: `dto.pagination.page = 99` vẫn
 * chạy được. Với một hợp đồng thì đó đúng là lỗ hổng cần bịt.
 */
function freezeDeep(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;

  if (Array.isArray(value)) {
    value.forEach(freezeDeep);
    return Object.freeze(value);
  }

  for (const key of Object.keys(value)) freezeDeep(value[key]);
  return Object.freeze(value);
}

/**
 * Đọc giá trị ra dạng thuần.
 *
 * Bản ghi Sequelize mang theo dataValues, _previousDataValues và cả chuỗi
 * prototype của nó. Nếu một bản ghi lọt vào DTO thì thứ chảy ra ngoài API sẽ là
 * TOÀN BỘ cột của bảng - kể cả cột không ai định công bố. Đây là chốt chặn duy
 * nhất cho việc đó.
 */
function toPlain(row) {
  if (row === null || row === undefined) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

/** Ngày giờ về ISO. Trả null thay vì 'Invalid Date' khi dữ liệu hỏng. */
function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// ==================================================================
// SẮP XẾP (Nhiệm vụ 10)
//
//   `supported` nói thật về việc trường đó có sắp được ở tầng cơ sở dữ liệu hay
//   không. Hàng đợi đọc lifecycle_events - bảng đó KHÔNG có tiêu đề và KHÔNG có
//   thời điểm sửa của thực thể, nên 'title' và 'updatedAt' chỉ sắp được TRONG
//   MỘT TRANG sau khi đã bồi dữ liệu. Sắp một trang rồi gọi đó là sắp xếp là nói
//   dối người dùng: trang 2 sẽ không nối tiếp trang 1.
//
//   Vì vậy hai trường đó được KHAI BÁO trong hợp đồng (giao diện thấy chúng tồn
//   tại) nhưng bị từ chối bằng lỗi 400 nói rõ lý do, thay vì âm thầm bỏ qua.
// ==================================================================

const SORT_FIELDS = Object.freeze({
  eventTime: Object.freeze({
    field: 'eventTime',
    label: 'Event time',
    supported: true,
    // Sắp theo `seq` chứ không theo created_at: nhiều sự kiện của cùng một thao
    // tác trùng mốc thời gian tới mili-giây (lỗi đã gặp ở Sprint 7 Phần 4).
    column: 'seq'
  }),
  createdAt: Object.freeze({
    field: 'createdAt',
    label: 'Event created',
    supported: true,
    column: 'created_at'
  }),
  module: Object.freeze({
    field: 'module',
    label: 'Module',
    supported: true,
    column: 'entity_type'
  }),
  title: Object.freeze({
    field: 'title',
    label: 'Title',
    supported: false,
    column: null,
    reason: 'Titles live in module tables, not in lifecycle_events.'
  }),
  updatedAt: Object.freeze({
    field: 'updatedAt',
    label: 'Entity updated',
    supported: false,
    column: null,
    reason: 'Entity update time lives in module tables, not in lifecycle_events.'
  })
});

const SORT_FIELD_KEYS = Object.freeze(Object.keys(SORT_FIELDS));
const SUPPORTED_SORT_FIELDS = Object.freeze(
  SORT_FIELD_KEYS.filter(k => SORT_FIELDS[k].supported)
);

const SORT_DIRECTIONS = Object.freeze(['asc', 'desc']);

const DEFAULT_SORT = Object.freeze({ field: 'eventTime', direction: 'desc' });

// ==================================================================
// LỌC (Nhiệm vụ 9)
//
//   Cùng lý do như trên: 'search' không phục vụ được từ lifecycle_events vì
//   bảng đó không chứa một ký tự văn bản nào của thực thể. Khai báo ra, đánh dấu
//   chưa hỗ trợ, và từ chối rõ ràng.
// ==================================================================

const FILTER_FIELDS = Object.freeze({
  entityType: Object.freeze({ field: 'entityType', supported: true, multiple: true }),
  lifecycleState: Object.freeze({ field: 'lifecycleState', supported: true, multiple: true }),
  eventCategory: Object.freeze({ field: 'eventCategory', supported: true, multiple: true }),
  eventType: Object.freeze({ field: 'eventType', supported: true, multiple: true }),
  actor: Object.freeze({ field: 'actor', supported: true, multiple: false }),
  dateRange: Object.freeze({ field: 'dateRange', supported: true, multiple: false }),
  search: Object.freeze({
    field: 'search',
    supported: false,
    multiple: false,
    reason: 'lifecycle_events stores no entity text; keyword search needs per-module hydration.'
  })
});

const FILTER_FIELD_KEYS = Object.freeze(Object.keys(FILTER_FIELDS));

const PAGINATION_LIMITS = Object.freeze({ MIN: 1, MAX: 100, DEFAULT: 20 });

module.exports = {
  CONTRACT_VERSION,
  freezeDeep,
  toPlain,
  toIso,
  SORT_FIELDS,
  SORT_FIELD_KEYS,
  SUPPORTED_SORT_FIELDS,
  SORT_DIRECTIONS,
  DEFAULT_SORT,
  FILTER_FIELDS,
  FILTER_FIELD_KEYS,
  PAGINATION_LIMITS
};
