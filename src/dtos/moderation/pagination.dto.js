'use strict';
const { freezeDeep, PAGINATION_LIMITS } = require('./contract');

/**
 * HỢP ĐỒNG PHÂN TRANG (Epic 1, Sprint C Phần 2.5, Nhiệm vụ 8).
 *
 * MỘT khuôn duy nhất cho MỌI endpoint của Moderation. Không endpoint nào được
 * tự chế khuôn riêng.
 *
 * Vì sao có cả `pages`, `hasNext`, `hasPrevious` khi giao diện thừa sức tự tính:
 * ba con số đó phải được tính từ CÙNG một ảnh chụp với `total`. Nếu để giao diện
 * tự suy ra thì nó sẽ suy từ dữ liệu của lần gọi trước, và nút "Trang sau" sẽ
 * sáng lên ở đúng thời điểm không còn trang sau nữa.
 */

function clampLimit(limit) {
  const parsed = parseInt(limit, 10) || PAGINATION_LIMITS.DEFAULT;
  return Math.min(Math.max(parsed, PAGINATION_LIMITS.MIN), PAGINATION_LIMITS.MAX);
}

function clampPage(page) {
  return Math.max(parseInt(page, 10) || 1, 1);
}

/**
 * @param {number} total  tổng số bản ghi khớp bộ lọc (KHÔNG phải số dòng trang này)
 */
function buildPagination(total, page, limit) {
  const safeLimit = clampLimit(limit);
  const safePage = clampPage(page);
  const safeTotal = Math.max(parseInt(total, 10) || 0, 0);
  const pages = safeLimit > 0 ? Math.ceil(safeTotal / safeLimit) : 0;

  return freezeDeep({
    page: safePage,
    limit: safeLimit,
    total: safeTotal,
    pages,
    hasNext: safePage < pages,
    hasPrevious: safePage > 1 && safeTotal > 0
  });
}

/** Phân trang cho khối không có dữ liệu - vẫn ĐỦ trường, không rút gọn. */
function emptyPagination(page, limit) {
  return buildPagination(0, page, limit);
}

module.exports = { buildPagination, emptyPagination, clampLimit, clampPage };
