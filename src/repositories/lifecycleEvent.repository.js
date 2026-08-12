'use strict';
const { Op } = require('sequelize');
const { sequelize, LifecycleEvent, User, UserProfile } = require('../models');

/**
 * TẦNG TRUY VẤN DUY NHẤT của `lifecycle_events`.
 *
 * CHỈ GHI THÊM: ở đây KHÔNG có update() và KHÔNG có destroy(). Đó không phải
 * thiếu sót - Epic 1 xây nhật ký kiểm toán mà Epic 2 sẽ đọc, và cách duy nhất
 * khiến "không ai sửa được lịch sử" thành sự thật là không tồn tại đường sửa
 * ngay từ tầng dữ liệu.
 *
 * NGOẠI LỆ DUY NHẤT là clearCurrent(): hạ cờ is_current của dòng cũ. Nó không
 * sửa NỘI DUNG một sự kiện nào, chỉ dời con trỏ "dòng nào đang hiện hành" - và
 * bắt buộc phải có, vì khoá duy nhất trên cột sinh current_entity_key sẽ từ
 * chối dòng mới nếu dòng cũ chưa nhả cờ.
 *
 * Repository KHÔNG biết quy tắc nghiệp vụ nào: chuyển trạng thái nào hợp lệ, ai
 * được xoá, khi nào hết hạn hoàn tác - tất cả nằm ở lifecycleEngine.service và
 * (sau này) ở adapter của từng module.
 */
class LifecycleEventRepository {
  constructor() {
    this.actorInclude = {
      model: User,
      as: 'actor',
      attributes: ['id', 'username', 'email', 'role'],
      required: false,
      include: [{
        model: UserProfile,
        as: 'profile',
        attributes: ['first_name', 'last_name', 'avatar_url'],
        required: false
      }]
    };
  }

  // ------------------------------------------------------------------
  // 1. GHI (chỉ thêm)
  // ------------------------------------------------------------------

  /**
   * Thêm một dòng sự kiện.
   *
   * `options.transaction` do engine truyền vào: sự kiện chuyển trạng thái phải
   * nằm CÙNG giao dịch với lần ghi trạng thái của thực thể, nếu không hai nơi
   * sẽ lệch nhau ngay lần đầu có lỗi.
   */
  async append(data, options = {}) {
    return LifecycleEvent.create(data, options);
  }

  /**
   * Hạ cờ hiện hành của MỘT thực thể.
   *
   * Phải chạy TRƯỚC khi thêm dòng hiện hành mới, trong cùng giao dịch: khoá duy
   * nhất uq_lifecycle_events_current chỉ cho phép một dòng mang cờ tại một thời
   * điểm, nên thứ tự ngược lại sẽ báo lỗi trùng khoá.
   */
  async clearCurrent(entityType, entityId, options = {}) {
    return LifecycleEvent.update(
      { is_current: false },
      {
        where: { entity_type: entityType, entity_id: entityId, is_current: true },
        transaction: options.transaction
      }
    );
  }

  // ------------------------------------------------------------------
  // 2. ĐỌC
  // ------------------------------------------------------------------

  /**
   * Timeline của MỘT thực thể, cũ -> mới.
   *
   * Sắp theo `seq` chứ KHÔNG theo created_at: nhiều sự kiện của cùng một thao
   * tác trùng mốc thời gian, và khi đó created_at cho ra thứ tự bất kỳ. Đây
   * đúng là lỗi đã quan sát được ở Sprint 7 Phần 4 và đã sửa bằng cách này.
   */
  async findTimeline(entityType, entityId, { categories = null, withActor = true } = {}) {
    const where = { entity_type: entityType, entity_id: entityId };
    if (categories && categories.length) where.event_category = { [Op.in]: categories };

    return LifecycleEvent.findAll({
      where,
      include: withActor ? [this.actorInclude] : [],
      order: [['seq', 'ASC']]
    });
  }

  /** Dòng hiện hành của MỘT thực thể - trạng thái vòng đời đang có hiệu lực. */
  async findCurrent(entityType, entityId) {
    return LifecycleEvent.findOne({
      where: { entity_type: entityType, entity_id: entityId, is_current: true }
    });
  }

  /**
   * Dòng hiện hành của NHIỀU thực thể một lượt.
   *
   * Dùng khi một trang danh sách cần trạng thái vòng đời của cả trang: một truy
   * vấn cho 20 dòng thay vì 20 truy vấn trong vòng lặp (cùng bài học N+1 với
   * supportEvent.repository.findForTickets).
   */
  async findCurrentMany(entityType, entityIds) {
    if (!entityIds || !entityIds.length) return [];
    return LifecycleEvent.findAll({
      where: {
        entity_type: entityType,
        entity_id: { [Op.in]: entityIds },
        is_current: true
      }
    });
  }

  /** Sự kiện MỚI NHẤT của một thực thể, kể cả sự kiện thất bại. */
  async findLatest(entityType, entityId) {
    return LifecycleEvent.findOne({
      where: { entity_type: entityType, entity_id: entityId },
      order: [['seq', 'DESC']]
    });
  }

  /**
   * Chỉ mục chéo mọi module: "những gì đang ở trạng thái X".
   *
   * ĐÂY LÀ LÝ DO `is_current` tồn tại. Sprint A Quyết định 1 bỏ bảng
   * lifecycle_records, nên trạng thái nằm rải ở 15 bảng thực thể; nếu không có
   * chỉ mục này thì Trash Center và Lifecycle Admin Center phải UNION 15 nhánh
   * mỗi lần mở trang. Ở đây chỉ còn một findAndCountAll có chỉ mục - đúng khuôn
   * phân trang dùng khắp dự án.
   *
   * Repository KHÔNG quyết định ai được nhìn thấy gì: `entityTypes` do service
   * truyền xuống từ quyền người xem, không bao giờ nhận thẳng từ query string.
   */
  async findByLifecycleState(state, {
    entityTypes = null,
    actorId = null,
    page = 1,
    limit = 20
  } = {}) {
    const where = { is_current: true, lifecycle_state_after: state };
    if (entityTypes && entityTypes.length) where.entity_type = { [Op.in]: entityTypes };
    if (actorId) where.actor_id = actorId;

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);

    return LifecycleEvent.findAndCountAll({
      where,
      order: [['seq', 'DESC']],
      limit: safeLimit,
      offset: (safePage - 1) * safeLimit
    });
  }

  /** Mọi sự kiện của MỘT thao tác hàng loạt - nền tảng cho "hoàn tác cả lô". */
  async findByBatch(batchId) {
    if (!batchId) return [];
    return LifecycleEvent.findAll({
      where: { batch_id: batchId },
      order: [['seq', 'ASC']]
    });
  }

  /** Mọi sự kiện của MỘT chuỗi nghiệp vụ, xuyên nhiều thực thể. */
  async findByCorrelation(correlationId) {
    if (!correlationId) return [];
    return LifecycleEvent.findAll({
      where: { correlation_id: correlationId },
      order: [['seq', 'ASC']]
    });
  }

  // ------------------------------------------------------------------
  // 3. ĐẾM (phục vụ Monitoring của Epic 6 sau này)
  // ------------------------------------------------------------------

  /** Đếm theo trạng thái vòng đời hiện hành, tách theo module. */
  async countCurrentByState() {
    const rows = await LifecycleEvent.findAll({
      attributes: [
        'entity_type',
        'lifecycle_state_after',
        [sequelize.fn('COUNT', sequelize.col('id')), 'total']
      ],
      where: { is_current: true },
      group: ['entity_type', 'lifecycle_state_after'],
      raw: true
    });
    return rows.map(r => ({
      entityType: r.entity_type,
      lifecycleState: r.lifecycle_state_after,
      total: Number(r.total) || 0
    }));
  }

  /** Đếm sự kiện theo loại trong một khoảng - nguồn số liệu cho bảng theo dõi. */
  async countByEventType({ since = null, categories = null } = {}) {
    const where = {};
    if (since) where.created_at = { [Op.gte]: since };
    if (categories && categories.length) where.event_category = { [Op.in]: categories };

    const rows = await LifecycleEvent.findAll({
      attributes: ['event_type', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      where,
      group: ['event_type'],
      raw: true
    });
    return rows.map(r => ({ eventType: r.event_type, total: Number(r.total) || 0 }));
  }

  /** Chạy một khối trong giao dịch - cùng khuôn với các repository khác. */
  async runInTransaction(work) {
    return sequelize.transaction(work);
  }
}

module.exports = new LifecycleEventRepository();
