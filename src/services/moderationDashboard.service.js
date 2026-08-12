'use strict';
const moderationRepository = require('../repositories/moderation.repository');
const queueService = require('./moderationQueue.service');
const registry = require('./moderationRegistry');
const { buildDashboardDto, buildModuleDto, buildFilter } = require('../dtos/moderation');

/**
 * BỘ TỔNG HỢP BẢNG ĐIỀU KHIỂN (Epic 1, Sprint C Phần 2, Nhiệm vụ 5).
 *
 * Trả về ĐÚNG MỘT Dashboard DTO. Không dựng biểu đồ, không chuẩn bị dữ liệu cho
 * thư viện biểu đồ nào, không sinh HTML.
 *
 * MỘT truy vấn đếm gộp phục vụ CẢ BA phần số liệu (tổng, sức khoẻ module, phân
 * bố). Gọi ba lần đếm riêng sẽ cho ra cùng con số nhưng tốn gấp ba, và tệ hơn là
 * ba ảnh chụp ở ba thời điểm khác nhau - hai ô trên cùng một màn hình có thể
 * cộng không khớp nhau.
 *
 * Sprint C Phần 2.5: `moduleHealth` dùng ĐÚNG Module DTO mà '/modules' trả về,
 * không phải một khuôn rút gọn thứ hai - nên giao diện dùng chung một hàm dựng
 * thẻ module cho cả hai màn hình.
 */

/** Cộng dồn kết quả GROUP BY thành { entityType -> { total, byState } }. */
function foldGrouped(grouped, scope) {
  const modules = new Map(scope.map(entityType => [entityType, { total: 0, byState: {} }]));

  const byState = {};
  let total = 0;

  for (const row of grouped) {
    total += row.total;
    byState[row.lifecycleState] = (byState[row.lifecycleState] || 0) + row.total;

    const bucket = modules.get(row.entityType);
    if (!bucket) continue; // ngoài phạm vi quyền, hoặc module đã gỡ
    bucket.byState[row.lifecycleState] = row.total;
    bucket.total += row.total;
  }

  return { modules, byState, total };
}

class ModerationDashboardService {
  /**
   * Toàn bộ bảng điều khiển trong một lần gọi.
   *
   * Bốn nguồn chạy song song: đếm gộp, hai dòng sự kiện, đếm theo nhóm. Chúng
   * không phụ thuộc nhau nên không có lý do để chờ nhau.
   */
  async build(scope, access, { recentLimit = 10 } = {}) {
    const allowed = registry.resolveScope(scope);
    const limit = Math.min(Math.max(parseInt(recentLimit, 10) || 10, 1), 50);

    // Hai dòng sự kiện dùng CHUNG hợp đồng bộ lọc như mọi hàng đợi khác - không
    // có đường tắt riêng cho bảng điều khiển.
    const recentFilter = buildFilter({ page: 1, limit });

    const [grouped, recentLifecycle, recentActivity, categoryCounts] = await Promise.all([
      moderationRepository.countCurrentGrouped({ entityTypes: allowed }),
      queueService.build('recent_lifecycle', recentFilter, allowed, access),
      queueService.build('recent_activity', recentFilter, allowed, access),
      moderationRepository.countByCategory({ entityTypes: allowed })
    ]);

    const folded = foldGrouped(grouped, allowed);

    // Module DTO cho MỌI module trong phạm vi, kể cả module đang bằng 0. Một
    // module biến mất khỏi bảng đọc ra thành "không tồn tại" chứ không phải
    // "chưa có dữ liệu".
    const modules = registry.all()
      .filter(entry => allowed.includes(entry.entityType))
      .map(entry => buildModuleDto(
        entry,
        folded.modules.get(entry.entityType) || { total: 0, byState: {} },
        access
      ));

    return buildDashboardDto({
      summary: {
        trackedEntities: folded.total,
        modulesTracked: allowed.length,
        byLifecycleState: folded.byState,
        byEventCategory: categoryCounts.reduce((acc, r) => {
          acc[r.category] = r.total;
          return acc;
        }, {})
      },
      modules,
      recentActivity: recentActivity.items,
      recentLifecycle: recentLifecycle.items,
      queues: queueService.describe()
    });
  }

  /** Module DTO cho endpoint '/modules'. Cùng một bộ dựng, cùng một khuôn. */
  async buildModules(scope, access) {
    const allowed = registry.resolveScope(scope);
    const grouped = await moderationRepository.countCurrentGrouped({ entityTypes: allowed });
    const folded = foldGrouped(grouped, allowed);

    return registry.all()
      .filter(entry => allowed.includes(entry.entityType))
      .map(entry => buildModuleDto(
        entry,
        folded.modules.get(entry.entityType) || { total: 0, byState: {} },
        access
      ));
  }
}

module.exports = new ModerationDashboardService();
