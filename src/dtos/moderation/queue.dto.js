'use strict';
const { CONTRACT_VERSION, freezeDeep } = require('./contract');
const { buildPagination } = require('./pagination.dto');
const { echoFilter } = require('./filter.dto');

/**
 * HỢP ĐỒNG HÀNG ĐỢI (Epic 1, Sprint C Phần 2.5, Nhiệm vụ 2).
 *
 *      queue -> name -> count -> filters -> items -> pagination
 *
 * MỌI hàng đợi trả về ĐÚNG khuôn này. Thùng rác, Lưu trữ, Hoạt động gần đây,
 * Vòng đời gần đây - và mọi hàng đợi Sprint sau thêm vào (Delete Requests,
 * Pending Review, Automation) - đều phải vừa khuôn, nếu không thì màn hình đọc
 * hàng đợi phải có nhánh riêng cho từng cái, đúng thứ Sprint này tồn tại để tránh.
 *
 * `count` là TỔNG số bản ghi khớp bộ lọc, KHÔNG phải số dòng của trang hiện tại.
 * Hai con số đó bằng nhau ở trang đầu của một hàng đợi nhỏ, và đó chính là lý do
 * lẫn lộn giữa chúng thường lọt qua kiểm thử.
 */

function buildQueueDto({
  key,
  label,
  kind,
  states = null,
  items = [],
  total = 0,
  filter,
  scope = []
}) {
  return freezeDeep({
    contractVersion: CONTRACT_VERSION,

    queue: {
      key,
      label,
      kind,
      // Trạng thái vòng đời mà hàng đợi này lọc theo. `null` với hàng đợi dạng
      // dòng sự kiện - chúng không gắn với một trạng thái nào.
      states: states ? states.slice() : null
    },

    count: total,
    items,
    pagination: buildPagination(total, filter.page, filter.limit),

    filters: echoFilter(filter),
    sort: { field: filter.sort.field, direction: filter.sort.direction },

    // Phạm vi module thực sự được truy vấn sau khi cắt theo quyền người xem.
    // Có mặt để giao diện không phải đoán vì sao một module vắng khỏi kết quả.
    scope: scope.slice()
  });
}

module.exports = { buildQueueDto };
