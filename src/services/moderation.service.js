'use strict';
const moderationRepository = require('../repositories/moderation.repository');
const registry = require('./moderationRegistry');
const hydrator = require('./moderationHydrator');
const queueService = require('./moderationQueue.service');
const dashboardService = require('./moderationDashboard.service');
const bulkService = require('./moderationBulk.service');
const { LifecycleEvent } = require('../models');
const {
  CONTRACT_VERSION,
  buildFilter,
  buildTimelineDto,
  describeFilterContract,
  freezeDeep
} = require('../dtos/moderation');

/**
 * MODERATION CENTER - TẦNG ĐIỀU PHỐI (Epic 1, Sprint C Phần 2).
 *
 * Nằm HOÀN TOÀN BÊN TRÊN Lifecycle Platform:
 *
 *      Controller -> Moderation Service -> Registry -> Hydrator -> Repository
 *                                                   -> lifecycle_events (chỉ đọc)
 *
 * BỐN ĐIỀU FILE NÀY KHÔNG BAO GIỜ LÀM:
 *
 *   1. Không biết nghiệp vụ của module nào. Không có một dòng nào nói về công
 *      thức, cuộc thi, gói thành viên hay FAQ. Toàn bộ quy tắc đó nằm trong
 *      adapter của Sprint B và không được sao chép lên đây.
 *   2. Không có `if (entityType === ...)`. Mọi phân nhánh theo module đi qua sổ
 *      đăng ký.
 *   3. Không tự chuyển trạng thái vòng đời. Sprint này chỉ ĐỌC; khi Sprint sau
 *      thêm hành động, đường đi vẫn phải là service của module -> adapter ->
 *      engine, không có lối tắt.
 *   4. Không tự suy ra quyền (Sprint A Quyết định 9). Nó nhận `access` đã được
 *      middleware quyết, rồi quy đổi thành phạm vi module.
 *
 * SPRINT C PHẦN 2.5: mọi thứ ra khỏi đây đều là DTO đã đóng băng. Không bản ghi
 * Sequelize nào đi qua ranh giới này.
 */

class ModerationService {
  // ------------------------------------------------------------------
  // 1. PHẠM VI VÀ HỢP ĐỒNG ĐẦU VÀO
  // ------------------------------------------------------------------

  /**
   * Quy đổi quyền người xem thành danh sách entity_type được nhìn.
   *
   * Hôm nay chỉ có một câu trả lời: admin thấy toàn bộ 11 module. Vai trò
   * 'moderator' CHƯA TỒN TẠI trong hệ thống (Sprint C Phần 1 đã kiểm kê: chỉ có
   * admin / vip / premium / free), nên ở đây không có nhánh giả định nào cho nó.
   * Khi vai trò đó ra đời, chỗ cần sửa là ĐÚNG hàm này - không phải mười một
   * chỗ khác.
   */
  resolveScope(access) {
    if (!access || !access.isAdmin) {
      const error = new Error('Moderation Center is restricted to administrators.');
      error.status = 403;
      throw error;
    }
    return registry.entityTypes();
  }

  /**
   * Dựng bộ lọc chuẩn từ tham số thô.
   *
   * Danh sách hợp lệ đọc THẲNG từ sổ đăng ký và từ vựng đã đóng băng của Sprint
   * B, không chép tay lại: chép tay là cách chắc chắn nhất để hai nơi lệch nhau
   * sau vài Sprint.
   */
  buildFilter(raw = {}) {
    return buildFilter(raw, {
      allowedEntityTypes: registry.entityTypes(),
      allowedStates: LifecycleEvent.LIFECYCLE_STATE_VALUES,
      allowedCategories: Object.values(LifecycleEvent.CATEGORIES),
      allowedEventTypes: LifecycleEvent.EVENT_VALUES
    });
  }

  /** Mô tả hợp đồng lọc/sắp xếp - dữ liệu để giao diện dựng thanh lọc. */
  describeContract(access) {
    this.resolveScope(access);
    return freezeDeep({
      contractVersion: CONTRACT_VERSION,
      queues: queueService.describe(),
      modules: registry.entityTypes(),
      lifecycleStates: LifecycleEvent.LIFECYCLE_STATE_VALUES.slice(),
      publicationStates: LifecycleEvent.PUBLICATION_STATE_VALUES.slice(),
      eventCategories: Object.values(LifecycleEvent.CATEGORIES),
      eventTypes: LifecycleEvent.EVENT_VALUES.slice(),
      ...describeFilterContract(),
      // Truyền `access` xuống: khối bulk mang theo Permission DTO của từng
      // module, nên giao diện dựng được thanh thao tác mà không cần thêm một
      // lời gọi thứ tư chỉ để hỏi lại quyền.
      bulk: bulkService.describe(access)
    });
  }

  // ------------------------------------------------------------------
  // 2. ĐỌC
  // ------------------------------------------------------------------

  /** Bảng điều khiển -> Dashboard DTO. */
  async getDashboard(access, filter) {
    const scope = this.resolveScope(access);
    return dashboardService.build(scope, access, { recentLimit: filter.limit });
  }

  /** Một hàng đợi bất kỳ -> Queue DTO. */
  async getQueue(queueKey, access, filter) {
    const scope = this.resolveScope(access);
    return queueService.build(queueKey, filter, scope, access);
  }

  /** Danh mục module -> mảng Module DTO. */
  async listModules(access) {
    const scope = this.resolveScope(access);
    return dashboardService.buildModules(scope, access);
  }

  /**
   * Dòng sự kiện thô, có lọc -> Queue DTO.
   *
   * Dùng chính hàng đợi 'recent_lifecycle' thay vì tự truy vấn: trước Sprint 2.5
   * hàm này có đường đi riêng và tự dựng khuôn phản hồi riêng, nghĩa là hai nơi
   * cùng quyết định một hình dạng. Bộ lọc đã đủ sức thu hẹp theo nhóm và loại sự
   * kiện, nên đường thứ hai không còn lý do tồn tại.
   */
  async getEvents(access, filter) {
    return this.getQueue('recent_lifecycle', access, filter);
  }

  /**
   * Timeline hợp nhất của MỘT thực thể, bất kể module -> Timeline DTO.
   *
   * Cùng dữ liệu mà '/api/v1/<module>/:id/lifecycle' trả về, nhưng gọi được qua
   * một đường duy nhất cho cả 11 module - đó chính là điều khu quản trị cần khi
   * nó vừa đọc một dòng trong hàng đợi và chưa biết dòng đó thuộc module nào.
   *
   * KHÔNG thay thế và KHÔNG đụng tới các endpoint sẵn có của từng module.
   */
  async getTimeline(entityType, entityId, access, filter = null) {
    const scope = this.resolveScope(access);

    if (!registry.has(entityType) || !scope.includes(entityType)) {
      const error = new Error(`Unknown moderation entity type '${entityType}'.`);
      error.status = 400;
      throw error;
    }

    const categories = filter && filter.eventCategories.length ? filter.eventCategories : null;

    const [events, entity] = await Promise.all([
      moderationRepository.findEntityTimeline(entityType, entityId, { categories }),
      hydrator.hydrateOne(entityType, entityId)
    ]);

    if (!events.length && !entity) {
      const error = new Error('No lifecycle history for this item.');
      error.status = 404;
      throw error;
    }

    return buildTimelineDto({
      entityType,
      entityId,
      entry: registry.get(entityType),
      entity,
      events,
      labels: LifecycleEvent.LABELS
    });
  }

  // ------------------------------------------------------------------
  // 3. HÀNG LOẠT - mới chỉ có khung, xem moderationBulk.service
  // ------------------------------------------------------------------

  /** Khai báo khung hàng loạt: hành động nào có, module nào thực thi được. */
  describeBulk(access) {
    this.resolveScope(access);
    return bulkService.describe(access);
  }

  /**
   * Chạy một thao tác hàng loạt (Sprint C Phần 5).
   *
   * resolveScope() ném 403 nếu người gọi không phải quản trị viên - đó là chốt
   * chặn ĐẦU TIÊN, trước khi chạm vào bất kỳ mục nào. Sau đó mỗi mục còn được
   * kiểm tra quyền lần nữa theo module, và một lần nữa bên trong service của
   * module lúc thực thi.
   *
   * KHÔNG lọc `items` theo phạm vi rồi âm thầm bỏ phần còn lại: mục ngoài phạm
   * vi phải hiện ra thành một dòng kết quả có lý do, không phải biến mất.
   */
  async runBulk(access, { items, action }) {
    this.resolveScope(access);
    return bulkService.run({ items, action, access });
  }
}

module.exports = new ModerationService();
