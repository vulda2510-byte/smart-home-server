'use strict';
const { CONTRACT_VERSION, freezeDeep } = require('./contract');
const { buildPermissions } = require('./permission.dto');

/**
 * HỢP ĐỒNG MODULE (Epic 1, Sprint C Phần 2.5, Nhiệm vụ 5).
 *
 *      module -> name -> displayName -> counts -> health -> actions -> capabilities
 *
 * Giao diện KHÔNG BAO GIỜ tự suy ra những thứ này. Không tự dịch 'faq_question'
 * thành 'FAQ Question', không tự đoán module nào có nút Purge, không tự cộng số
 * liệu. Mọi thứ đó đến từ đây, một nguồn.
 *
 * VỀ `health` - đọc kỹ trước khi dùng:
 *
 * Ba giá trị dưới đây là MÔ TẢ SỰ THẬT, không phải mức độ cảnh báo. Không có
 * ngưỡng nào, không có "đỏ/vàng/xanh", không có ý "module này đang có vấn đề".
 * Đặt ngưỡng cảnh báo là việc của Monitoring (Epic 6) và nó cần dữ liệu theo
 * thời gian mà hôm nay chưa có. Bịa ra một ngưỡng ở đây sẽ khiến màn hình báo
 * động về một thứ không ai từng định nghĩa.
 *
 *      idle    - chưa có dòng vòng đời nào (module đã nối nhưng chưa dùng tới)
 *      clean   - có dòng vòng đời, không mục nào đang ở Thùng rác hay Lưu trữ
 *      holding - đang giữ mục ở Thùng rác hoặc Lưu trữ
 */

const HEALTH = Object.freeze({
  IDLE: 'idle',
  CLEAN: 'clean',
  HOLDING: 'holding'
});

/**
 * Thứ tự cố định của danh sách thao tác.
 * Cố định để giao diện không phải tự sắp, và để hai module không bao giờ hiện
 * cùng bộ nút theo hai thứ tự khác nhau.
 */
const ACTION_ORDER = Object.freeze([
  'trash', 'restore', 'archive', 'purge', 'approve', 'bulk'
]);

function supportedActionsOf(capabilities) {
  if (!capabilities) return [];
  return ACTION_ORDER.filter(action => !!capabilities[action]);
}

function healthOf(counts) {
  if (!counts.total) return HEALTH.IDLE;
  const held = (counts.byState.trash || 0) + (counts.byState.archived || 0);
  return held > 0 ? HEALTH.HOLDING : HEALTH.CLEAN;
}

/**
 * @param {object} entry   mục trong moderationRegistry
 * @param {object} counts  { total, byState } - đã cộng sẵn từ MỘT lần đếm gộp
 * @param {object} access  người xem
 */
function buildModuleDto(entry, counts, access) {
  const safeCounts = {
    total: counts && counts.total ? counts.total : 0,
    byState: counts && counts.byState ? { ...counts.byState } : {}
  };

  return freezeDeep({
    contractVersion: CONTRACT_VERSION,

    name: entry.entityType,
    displayName: entry.label,
    plural: entry.plural,
    apiBase: entry.apiBase,

    counts: {
      total: safeCounts.total,
      // Đủ bốn lát cắt hay dùng nhất, LUÔN có mặt kể cả khi bằng 0 - giao diện
      // không phải kiểm tra sự tồn tại của khoá trước khi đọc.
      active: safeCounts.byState.active || 0,
      archived: safeCounts.byState.archived || 0,
      trash: safeCounts.byState.trash || 0,
      purged: safeCounts.byState.purged || 0,
      byState: safeCounts.byState
    },

    health: healthOf(safeCounts),

    supportedActions: supportedActionsOf(entry.capabilities),
    capabilities: { ...entry.capabilities },
    permissions: buildPermissions(entry.capabilities, access)
  });
}

module.exports = { buildModuleDto, HEALTH, ACTION_ORDER, supportedActionsOf };
