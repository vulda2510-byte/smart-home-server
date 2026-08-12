'use strict';
const { Model } = require('sequelize');

/**
 * LIFECYCLE EVENT (Epic 1, Sprint B Phần 2) - một lần chuyển trạng thái vòng đời
 * của MỘT thực thể bất kỳ.
 *
 * Model này giữ TOÀN BỘ TỪ VỰNG dùng chung của Lifecycle Platform: tên trạng
 * thái, tên sự kiện, vai trò người thao tác, bản đồ chuyển trạng thái hợp lệ.
 * Khai báo thành DỮ LIỆU ở đây - đúng cách Feedback.STATUS_FLOW và
 * FAQ.STATUS_FLOW đang làm - để engine, repository và (sau này) mọi adapter
 * cùng đọc một nguồn, không nơi nào viết tay lại chuỗi trạng thái lần nữa.
 *
 * BẢNG NÀY CHỈ GHI THÊM. Xem chú thích đầu migration create-lifecycle-events.
 */
module.exports = (sequelize, DataTypes) => {
  class LifecycleEvent extends Model {
    static associate(models) {
      /**
       * Liên kết CHỈ ở tầng model, cột actor_id KHÔNG có khoá ngoại thật.
       * Cố ý: purge một tài khoản không được phép xoá trắng tên người đã thao
       * tác trong nhật ký kiểm toán. Sequelize join được mà không cần ràng buộc.
       */
      LifecycleEvent.belongsTo(models.User, { as: 'actor', foreignKey: 'actor_id' });
    }
  }

  // ==================================================================
  // 1. HAI TRỤC TRẠNG THÁI (Sprint A Quyết định 2)
  //
  //    Độc lập nhau. Một công thức đã 'published' vẫn có thể đang ở 'trash'.
  //    Mỗi module chỉ dùng tập con nó cần.
  // ==================================================================

  LifecycleEvent.PUBLICATION_STATES = Object.freeze({
    DRAFT: 'draft',
    PENDING_REVIEW: 'pending_review',
    APPROVED: 'approved',
    PUBLISHED: 'published',
    HIDDEN: 'hidden',
    REJECTED: 'rejected'
  });

  LifecycleEvent.LIFECYCLE_STATES = Object.freeze({
    ACTIVE: 'active',
    ARCHIVED: 'archived',
    DELETE_REQUESTED: 'delete_requested',
    DELETE_APPROVED: 'delete_approved',
    TRASH: 'trash',
    PURGED: 'purged'
  });

  LifecycleEvent.PUBLICATION_STATE_VALUES =
    Object.freeze(Object.values(LifecycleEvent.PUBLICATION_STATES));
  LifecycleEvent.LIFECYCLE_STATE_VALUES =
    Object.freeze(Object.values(LifecycleEvent.LIFECYCLE_STATES));

  /**
   * Chuyển trạng thái nào là HỢP LỆ trên trục vòng đời.
   *
   * Khai báo thành bản đồ dữ liệu thay vì rải if/else trong engine: thêm một
   * lối đi mới là thêm một phần tử, và không có lối tắt nào lọt qua mà không
   * xuất hiện ở đây.
   *
   * Ghi chú vì sao có 'active' -> 'delete_approved': nhóm A (Simple Delete -
   * Rules, FAQ) không có bước duyệt, nhưng vẫn đi qua ĐÚNG một quy trình, chỉ
   * bỏ qua các chặng tuỳ chọn. Một quy trình bốn cấu hình, không phải bốn quy
   * trình.
   *
   * 'purged' là trạng thái cuối và không có lối ra: hàng đã bị xoá thật khỏi cơ
   * sở dữ liệu (Sprint A Quyết định 11), chỉ còn lại chính dòng sự kiện này.
   */
  LifecycleEvent.LIFECYCLE_TRANSITIONS = Object.freeze({
    active: ['archived', 'delete_requested', 'delete_approved'],
    archived: ['active', 'delete_requested', 'delete_approved'],
    delete_requested: ['active', 'archived', 'delete_approved'],
    delete_approved: ['trash', 'active'],
    trash: ['active', 'archived', 'purged'],
    purged: []
  });

  // ==================================================================
  // 2. HỢP ĐỒNG SỰ KIỆN - ĐÃ ĐÓNG BĂNG (Sprint B Phần 2, Bước 8)
  //
  //    Epic 2 (Audit), 3 (Notification), 4 (Automation), 5 (Moderation) và 6
  //    (Monitoring) đọc thẳng những tên này. Coi như API công khai: thêm được,
  //    đổi tên thì phải tăng event_version.
  //
  //    KHÔNG có sự kiện riêng của module nào ở đây.
  // ==================================================================

  LifecycleEvent.EVENTS = Object.freeze({
    // --- Vòng đời xuất bản ---
    CREATED: 'created',
    UPDATED: 'updated',
    SUBMITTED: 'submitted',
    APPROVED: 'approved',
    REJECTED: 'rejected',
    PUBLISHED: 'published',
    HIDDEN: 'hidden',
    ARCHIVED: 'archived',

    // --- Quy trình xoá ---
    DELETE_REQUESTED: 'delete_requested',
    DELETE_CANCELLED: 'delete_cancelled',
    DELETE_APPROVED: 'delete_approved',
    DELETE_REJECTED: 'delete_rejected',
    DELETE_EXPIRED: 'delete_expired',
    MOVED_TO_TRASH: 'moved_to_trash',
    RESTORED: 'restored',
    PURGED: 'purged',
    RETENTION_WARNING: 'retention_warning',

    // --- Từ chối (không đổi trạng thái) ---
    TRANSITION_DENIED: 'transition_denied',
    PERMISSION_DENIED: 'permission_denied',

    // --- Tự động hoá & sự cố ---
    AUTOMATION_STARTED: 'automation_started',
    AUTOMATION_COMPLETED: 'automation_completed',
    AUTOMATION_FAILED: 'automation_failed',
    DELETE_FAILED: 'delete_failed',
    RESTORE_FAILED: 'restore_failed',
    PURGE_FAILED: 'purge_failed'
  });

  LifecycleEvent.EVENT_VALUES = Object.freeze(Object.values(LifecycleEvent.EVENTS));

  /**
   * Nhóm sự kiện.
   *
   * Chỉ 'transition' mới được mang cờ is_current: các nhóm còn lại ghi lại
   * những việc ĐÃ THỬ nhưng KHÔNG làm đổi trạng thái. Nếu một lần từ chối quyền
   * cũng nhận cờ hiện hành thì mục đó sẽ biến mất khỏi Trash Center.
   */
  LifecycleEvent.CATEGORIES = Object.freeze({
    TRANSITION: 'transition',
    FAILURE: 'failure',
    PERMISSION: 'permission',
    AUTOMATION: 'automation'
  });

  // Sự kiện nào thuộc nhóm nào. Mọi tên không có mặt ở đây mặc định là
  // 'transition' - xem categoryFor().
  LifecycleEvent.EVENT_CATEGORY = Object.freeze({
    transition_denied: LifecycleEvent.CATEGORIES.FAILURE,
    delete_failed: LifecycleEvent.CATEGORIES.FAILURE,
    restore_failed: LifecycleEvent.CATEGORIES.FAILURE,
    purge_failed: LifecycleEvent.CATEGORIES.FAILURE,
    permission_denied: LifecycleEvent.CATEGORIES.PERMISSION,
    automation_started: LifecycleEvent.CATEGORIES.AUTOMATION,
    automation_completed: LifecycleEvent.CATEGORIES.AUTOMATION,
    automation_failed: LifecycleEvent.CATEGORIES.AUTOMATION,
    // Cảnh báo sắp hết hạn KHÔNG làm đổi trạng thái - nó chỉ là một lời nhắc.
    retention_warning: LifecycleEvent.CATEGORIES.AUTOMATION
  });

  LifecycleEvent.categoryFor = function categoryFor(eventType) {
    return LifecycleEvent.EVENT_CATEGORY[eventType] || LifecycleEvent.CATEGORIES.TRANSITION;
  };

  /** Sự kiện này có được phép mang cờ hiện hành không. */
  LifecycleEvent.isCurrentBearing = function isCurrentBearing(eventType) {
    return LifecycleEvent.categoryFor(eventType) === LifecycleEvent.CATEGORIES.TRANSITION;
  };

  // ==================================================================
  // 3. NGƯỜI THAO TÁC
  //
  //    Engine KHÔNG tự suy ra vai trò (Sprint A Quyết định 9) - nó chỉ ghi lại
  //    vai trò mà tầng trên đã quyết. Danh sách ở đây để mọi nơi gọi cùng một
  //    tên, không phải để engine kiểm tra quyền.
  // ==================================================================

  LifecycleEvent.ACTOR_ROLES = Object.freeze({
    OWNER: 'owner',
    MODERATOR: 'moderator',
    ADMIN: 'admin',
    SYSTEM: 'system'
  });

  LifecycleEvent.SOURCES = Object.freeze({
    USER: 'user',
    ADMIN: 'admin',
    SYSTEM: 'system',
    AUTOMATION: 'automation',
    MIGRATION: 'migration'
  });

  // Nhãn hiển thị - một nguồn duy nhất cho Timeline ở Profile lẫn khu quản trị.
  LifecycleEvent.LABELS = Object.freeze({
    created: 'Created',
    updated: 'Updated',
    submitted: 'Submitted for review',
    approved: 'Approved',
    rejected: 'Rejected',
    published: 'Published',
    hidden: 'Hidden',
    archived: 'Archived',
    delete_requested: 'Delete requested',
    delete_cancelled: 'Delete cancelled',
    delete_approved: 'Delete approved',
    delete_rejected: 'Delete rejected',
    delete_expired: 'Undo window expired',
    moved_to_trash: 'Moved to Trash',
    restored: 'Restored',
    purged: 'Permanently deleted',
    retention_warning: 'Retention warning sent',
    transition_denied: 'Action blocked',
    permission_denied: 'Permission denied',
    automation_started: 'Automation started',
    automation_completed: 'Automation completed',
    automation_failed: 'Automation failed',
    delete_failed: 'Delete failed',
    restore_failed: 'Restore failed',
    purge_failed: 'Permanent delete failed'
  });

  // Phiên bản hợp đồng hiện hành. Xem Sprint A Quyết định 6.
  LifecycleEvent.CURRENT_VERSION = 1;

  LifecycleEvent.init({
    id: {
      type: DataTypes.CHAR(100),
      primaryKey: true,
      allowNull: false
    },

    /**
     * Thứ tự GHI do MySQL cấp - khoá sắp xếp của mọi khung nhìn lịch sử.
     * created_at không bao giờ đủ: sự kiện cùng một thao tác trùng mốc thời gian
     * và khi đó thứ tự trả về là bất kỳ (đã gặp ở Sprint 7 Phần 4).
     */
    seq: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      allowNull: false,
      unique: true
    },

    event_type: { type: DataTypes.STRING(50), allowNull: false },
    event_category: { type: DataTypes.STRING(20), allowNull: false },
    event_version: {
      type: DataTypes.SMALLINT,
      allowNull: false,
      defaultValue: LifecycleEvent.CURRENT_VERSION
    },

    entity_type: { type: DataTypes.STRING(50), allowNull: false },
    entity_id: { type: DataTypes.CHAR(100), allowNull: false },

    publication_state_before: { type: DataTypes.STRING(30), allowNull: true },
    publication_state_after: { type: DataTypes.STRING(30), allowNull: true },
    lifecycle_state_before: { type: DataTypes.STRING(30), allowNull: true },
    lifecycle_state_after: { type: DataTypes.STRING(30), allowNull: true },

    actor_id: { type: DataTypes.CHAR(100), allowNull: true },
    actor_role: { type: DataTypes.STRING(30), allowNull: true },
    source: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: LifecycleEvent.SOURCES.SYSTEM
    },

    reason: { type: DataTypes.TEXT, allowNull: true },
    metadata: { type: DataTypes.JSON, allowNull: true },

    batch_id: { type: DataTypes.CHAR(100), allowNull: true },
    correlation_id: { type: DataTypes.CHAR(100), allowNull: true },

    is_current: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    }

    // `current_entity_key` CỐ Ý không khai báo: đó là cột SINH RA trong MySQL,
    // giữ khoá duy nhất cho bất biến "một dòng hiện hành". Khai báo ở đây sẽ
    // khiến Sequelize thử ghi vào nó và MySQL từ chối.
  }, {
    sequelize,
    modelName: 'LifecycleEvent',
    tableName: 'lifecycle_events',
    // Chỉ có created_at: một dòng nhật ký không bao giờ được sửa nội dung, nên
    // updated_at sẽ luôn bằng created_at và chỉ gây hiểu nhầm.
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false
  });

  return LifecycleEvent;
};
