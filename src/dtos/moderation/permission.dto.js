'use strict';
const { freezeDeep } = require('./contract');

/**
 * HỢP ĐỒNG QUYỀN (Epic 1, Sprint C Phần 2.5, Nhiệm vụ 6).
 *
 * Bảy cờ, LUÔN LUÔN có mặt đủ bảy, kể cả khi module không hỗ trợ thao tác đó -
 * khi ấy giá trị là `false`, không phải trường biến mất. Giao diện dựng nút từ
 * một khuôn cố định; một trường lúc có lúc không sẽ khiến nút "Xoá vĩnh viễn"
 * biến mất ở module này và hiện ra ở module kia mà không ai giải thích được.
 *
 * ĐÂY KHÔNG PHẢI LỜI HỨA THAO TÁC SẼ THÀNH CÔNG.
 *
 * Cờ ở đây trả lời đúng một câu: "module này CÓ đường đi đó, và người xem CÓ vai
 * trò đủ để thử". Quyết định cuối cùng vẫn nằm ở adapter của module tại thời
 * điểm thực thi - một cuộc thi đang chạy vẫn bị từ chối purge dù canPurge là
 * true, và đó là hành vi đúng. Sao chép quy tắc của adapter lên đây sẽ tạo ra
 * nơi thứ hai cùng quyết định một việc, đúng thứ Sprint B đã tránh.
 *
 * `capabilities` là DỮ LIỆU khai báo trong moderationRegistry, phản ánh những
 * endpoint mà Sprint B thực sự đã dựng - không phải quy tắc nghiệp vụ mới.
 */

const PERMISSION_KEYS = Object.freeze([
  'canView',
  'canRestore',
  'canArchive',
  'canDelete',
  'canPurge',
  'canBulk',
  'canApprove'
]);

/** Khuôn "không được gì" - dùng cho mục không tra được module. */
const DENY_ALL = freezeDeep(
  PERMISSION_KEYS.reduce((acc, key) => {
    acc[key] = false;
    return acc;
  }, {})
);

/**
 * @param {object|null} capabilities  cờ khai báo của module (moderationRegistry)
 * @param {object|null} access        người xem đã được middleware quyết quyền
 */
function buildPermissions(capabilities, access) {
  // Vai trò 'moderator' CHƯA TỒN TẠI trong hệ thống (Sprint C Phần 1 đã kiểm kê:
  // chỉ có admin / vip / premium / free). Ở đây cố ý không có nhánh giả định cho
  // nó - khi vai trò đó ra đời thì chỗ cần sửa là đúng hàm này.
  const isAdmin = !!(access && access.isAdmin);
  if (!isAdmin || !capabilities) return DENY_ALL;

  return freezeDeep({
    canView: true,
    canRestore: !!capabilities.restore,
    canArchive: !!capabilities.archive,
    canDelete: !!capabilities.trash,
    canPurge: !!capabilities.purge,
    canBulk: !!capabilities.bulk,
    canApprove: !!capabilities.approve
  });
}

module.exports = { buildPermissions, PERMISSION_KEYS, DENY_ALL };
