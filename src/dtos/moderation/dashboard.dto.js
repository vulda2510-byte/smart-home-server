'use strict';
const { CONTRACT_VERSION, freezeDeep } = require('./contract');

/**
 * HỢP ĐỒNG BẢNG ĐIỀU KHIỂN (Epic 1, Sprint C Phần 2.5, Nhiệm vụ 3).
 *
 * Sáu khối, luôn đủ sáu:
 *
 *      summary -> moduleHealth -> distribution -> recentActivity
 *              -> recentLifecycle -> queueSummary
 *
 * KHÔNG dựng dữ liệu cho biểu đồ. `distribution` là danh sách { key, label,
 * value } đã chuẩn hoá - hình dạng đó vẽ được bằng bất cứ thứ gì, kể cả không
 * vẽ. Nếu ở đây sinh sẵn `labels[]` và `datasets[]` theo khuôn của một thư viện
 * biểu đồ thì hợp đồng backend sẽ bị trói vào lựa chọn frontend, và đổi thư viện
 * sẽ thành đổi API.
 *
 * `recentActivity` và `recentLifecycle` đều là mảng ModerationItem - CÙNG khuôn
 * với các hàng đợi, không phải một khuôn rút gọn thứ hai.
 */

function buildDashboardDto({
  summary,
  modules,
  recentActivity,
  recentLifecycle,
  queues
}) {
  return freezeDeep({
    contractVersion: CONTRACT_VERSION,

    summary: {
      trackedEntities: summary.trackedEntities || 0,
      modulesTracked: summary.modulesTracked || 0,
      byLifecycleState: { ...(summary.byLifecycleState || {}) },
      byEventCategory: { ...(summary.byEventCategory || {}) },
      // Hai con số hay dùng nhất, nhấc lên tầng đầu để giao diện không phải tự
      // moi ra từ byLifecycleState rồi tự xử lý khoá vắng mặt.
      trash: (summary.byLifecycleState || {}).trash || 0,
      archived: (summary.byLifecycleState || {}).archived || 0
    },

    // Đầy đủ Module DTO, KHÔNG rút gọn: cùng một khuôn với '/modules' nên giao
    // diện dùng chung một hàm dựng thẻ cho cả hai màn hình.
    moduleHealth: modules,

    distribution: modules.map(m => ({
      key: m.name,
      label: m.displayName,
      value: m.counts.total
    })),

    recentActivity,
    recentLifecycle,

    queueSummary: queues
  });
}

module.exports = { buildDashboardDto };
