'use strict';
const { Op } = require('sequelize');
const { sequelize, FaqQuestion, FAQ, User, UserProfile } = require('../models');

/**
 * TẦNG TRUY VẤN của Question Queue (bảng `faq_questions`).
 *
 * Cùng module với faq.repository - hai bảng, một luồng: câu hỏi ở đây được admin
 * chuyển thành mục FAQ bên kia.
 *
 * Cùng chữ ký findAll(filters, scope) như các repository khác: `scope` do
 * SERVICE dựng từ quyền người xem, không bao giờ nhận thẳng từ query string.
 *
 * Repository KHÔNG chứa quy tắc nghiệp vụ: ngưỡng gộp trùng là bao nhiêu, khi
 * nào sinh FAQ nháp, ai được duyệt - tất cả nằm ở faqQuestion.service.
 */
class FaqQuestionRepository {
  constructor() {
    this.userInclude = {
      model: User,
      as: 'user',
      attributes: ['id', 'username', 'email', 'role'],
      required: false,
      include: [{
        model: UserProfile,
        as: 'profile',
        attributes: ['first_name', 'last_name', 'avatar_url'],
        required: false
      }]
    };

    this.reviewerInclude = {
      model: User,
      as: 'reviewer',
      attributes: ['id', 'username'],
      required: false
    };

    this.convertedInclude = {
      model: FAQ,
      as: 'convertedFaq',
      attributes: ['id', 'title', 'status'],
      required: false
    };
  }

  async runInTransaction(handler) {
    return sequelize.transaction(handler);
  }

  // ------------------------------------------------------------------
  // 1. GHI
  // ------------------------------------------------------------------

  async create(data, options = {}) {
    return FaqQuestion.create(data, options);
  }

  async update(id, patch) {
    await FaqQuestion.update(patch, { where: { id } });
    return this.findById(id);
  }

  async updateMany(ids, patch) {
    const [count] = await FaqQuestion.update(patch, { where: { id: { [Op.in]: ids } } });
    return count;
  }

  // ------------------------------------------------------------------
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.4)
  //
  //     CHỈ LƯU TRỮ. Không hàm nào ở đây quyết định KHI NÀO một câu hỏi
  //     được xoá hay khôi phục - đó là việc của adapter.
  //
  //     KHÔNG có hardDelete(): câu hỏi không bao giờ bị xoá vĩnh viễn
  //     (Sprint A Quyết định 12). Không viết hàm đó ra là cách chắc chắn nhất
  //     để không ai lỡ gọi nó.
  // ------------------------------------------------------------------

  /** Nạp một dòng KỂ CẢ khi đã xoá mềm - Thùng rác chỉ chứa những dòng đó. */
  async findByIdIncludingDeleted(id) {
    return FaqQuestion.findByPk(id, { paranoid: false });
  }

  /** Đọc NHIỀU câu hỏi theo id, kể cả dòng đã xoá mềm - một truy vấn cho cả trang. */
  async findByIdsIncludingDeleted(ids) {
    if (!ids || !ids.length) return [];
    return FaqQuestion.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
  }

  /**
   * Ghi trạng thái vòng đời lên MỘT bản ghi đã nạp sẵn.
   *
   * Dùng instance.update: update-theo-điều-kiện trên model paranoid tự chèn
   * điều kiện chưa-xoá nên không chạm được dòng đang trong Thùng rác.
   */
  async saveLifecycleState(entity, patch, options = {}) {
    return entity.update(patch, { transaction: options.transaction });
  }

  async softDelete(id, options = {}) {
    return FaqQuestion.destroy({ where: { id }, transaction: options.transaction });
  }

  async restoreRow(id, options = {}) {
    return FaqQuestion.restore({ where: { id }, transaction: options.transaction });
  }

  /**
   * Số câu hỏi con đang gom dưới MỘT câu hỏi đại diện.
   *
   * Đếm cả dòng đã xoá mềm (paranoid: false): một dòng con nằm trong Thùng rác
   * vẫn trỏ vào đại diện, nên xoá đại diện vẫn là làm đứt liên kết của nó.
   */
  async countDuplicatesOf(primaryId) {
    return FaqQuestion.count({ where: { duplicate_of: primaryId }, paranoid: false });
  }

  /** Danh sách theo trạng thái vòng đời - phục vụ Thùng rác. */
  async findByLifecycleState(state) {
    return FaqQuestion.findAll({
      where: { lifecycle_state: state },
      paranoid: false,
      order: [['updated_at', 'DESC']]
    });
  }

  async softDeleteMany(ids) {
    return FaqQuestion.destroy({ where: { id: { [Op.in]: ids } } });
  }

  /**
   * Tăng bộ đếm "đã được hỏi bao nhiêu lần" của câu ĐẠI DIỆN.
   *
   * UPDATE nguyên tử thay vì đọc-rồi-ghi: hai người gửi cùng một câu hỏi trong
   * cùng khoảnh khắc sẽ cùng đọc ra N rồi cùng ghi N+1, làm mất một lượt - và
   * chính bộ đếm này là thứ quyết định khi nào chạm ngưỡng sinh FAQ nháp.
   */
  async incrementTimesAsked(id, by = 1) {
    await FaqQuestion.increment('times_asked', { by, where: { id } });
    return this.findById(id);
  }

  // ------------------------------------------------------------------
  // 2. ĐỌC MỘT DÒNG
  // ------------------------------------------------------------------

  async findById(id) {
    return FaqQuestion.findByPk(id, {
      include: [this.userInclude, this.reviewerInclude, this.convertedInclude]
    });
  }

  /** Dòng của CHÍNH người dùng - dùng cho thao tác rút lại ở trang Profile. */
  async findOwnedById(id, userId) {
    return FaqQuestion.findOne({
      where: { id, user_id: userId },
      include: [this.convertedInclude]
    });
  }

  async findByTicket(ticketNumber) {
    return FaqQuestion.findOne({ where: { ticket_number: ticketNumber } });
  }

  // ------------------------------------------------------------------
  // 3. PHÁT HIỆN TRÙNG
  // ------------------------------------------------------------------

  /**
   * Tìm câu ĐẠI DIỆN có cùng chữ ký.
   *
   * Chỉ khớp trên dòng đại diện (duplicate_of IS NULL): nếu khớp phải một bản
   * trùng thì nhóm sẽ lồng nhau nhiều tầng và bộ đếm bị chia nhỏ ra khắp nơi.
   *
   * Bỏ qua các dòng đã bị người gửi rút lại - một câu hỏi đã rút không nên tiếp
   * tục thu hút câu mới vào nhóm của nó.
   */
  async findPrimaryByFingerprint(fingerprint) {
    if (!fingerprint) return null;
    return FaqQuestion.findOne({
      where: {
        fingerprint,
        duplicate_of: null,
        withdrawn_at: null
      },
      order: [['created_at', 'ASC']]
    });
  }

  /** Các bản trùng thuộc về một câu đại diện. */
  async findDuplicatesOf(primaryId) {
    return FaqQuestion.findAll({
      where: { duplicate_of: primaryId },
      include: [this.userInclude],
      order: [['created_at', 'ASC']]
    });
  }

  /**
   * Top Asked - những nhóm câu hỏi được hỏi nhiều nhất.
   *
   * CHỈ lấy dòng đại diện: các bản trùng có times_asked vô nghĩa (luôn là 1) nên
   * để lọt vào đây sẽ làm bảng xếp hạng đầy những dòng lặp.
   */
  async findTopAsked({ limit = 10, minTimes = 2, statuses = null } = {}) {
    const where = {
      duplicate_of: null,
      withdrawn_at: null,
      times_asked: { [Op.gte]: minTimes }
    };
    if (statuses && statuses.length) where.status = { [Op.in]: statuses };

    return FaqQuestion.findAll({
      where,
      include: [this.convertedInclude],
      order: [['times_asked', 'DESC'], ['created_at', 'ASC']],
      limit: Math.max(1, parseInt(limit, 10) || 10)
    });
  }

  // ------------------------------------------------------------------
  // 4. DANH SÁCH + BỘ LỌC + PHÂN TRANG
  // ------------------------------------------------------------------

  buildWhere(filters = {}, scope = {}) {
    const {
      search = '', status = '', category = '', sender = '',
      dateFrom = '', dateTo = ''
    } = filters;

    const where = {};
    const and = [];

    // --- Phạm vi bắt buộc: service quyết định, client không đặt được ---
    if (scope.userId) where.user_id = scope.userId;
    // Hàng chờ quản trị chỉ hiển thị câu ĐẠI DIỆN; bản trùng xem trong chi tiết
    // của nhóm. Nếu không, một câu hỏi phổ biến sẽ chiếm cả trang danh sách.
    if (scope.primaryOnly) where.duplicate_of = null;
    // Câu hỏi người gửi đã tự rút không nằm trong hàng chờ quản trị.
    if (scope.excludeWithdrawn) where.withdrawn_at = null;

    // --- Bộ lọc người dùng chọn ---
    if (status) where.status = status;
    if (category) where.category = category;

    if (sender === 'guest') where.user_id = null;
    if (sender === 'member') where.user_id = { [Op.ne]: null };

    // dateTo tính TRỌN ngày được chọn. Khoá là SYMBOL nên dùng cờ tường minh
    // thay vì đếm khoá của object.
    const createdRange = {};
    let hasDateFilter = false;
    if (dateFrom) { createdRange[Op.gte] = new Date(`${dateFrom}T00:00:00`); hasDateFilter = true; }
    if (dateTo) { createdRange[Op.lte] = new Date(`${dateTo}T23:59:59.999`); hasDateFilter = true; }
    if (hasDateFilter) where.created_at = createdRange;

    if (search) {
      and.push({
        [Op.or]: [
          { ticket_number: { [Op.like]: `%${search}%` } },
          { title: { [Op.like]: `%${search}%` } },
          { question: { [Op.like]: `%${search}%` } },
          { guest_name: { [Op.like]: `%${search}%` } },
          { guest_email: { [Op.like]: `%${search}%` } }
        ]
      });
    }

    if (and.length) where[Op.and] = and;
    return where;
  }

  async findAll(filters = {}, scope = {}) {
    const { page = 1, limit = 20, sort = 'newest' } = filters;

    const parsedLimit = Math.max(1, parseInt(limit, 10) || 20);
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);

    const orders = {
      newest: [['created_at', 'DESC']],
      oldest: [['created_at', 'ASC']],
      most_asked: [['times_asked', 'DESC'], ['created_at', 'ASC']],
      updated: [['updated_at', 'DESC']]
    };

    return FaqQuestion.findAndCountAll({
      where: this.buildWhere(filters, scope),
      include: [this.userInclude, this.reviewerInclude, this.convertedInclude],
      order: orders[sort] || orders.newest,
      limit: parsedLimit,
      offset: (parsedPage - 1) * parsedLimit,
      distinct: true
    });
  }

  // ------------------------------------------------------------------
  // 5. TỔNG HỢP
  // ------------------------------------------------------------------

  /** Số câu hỏi theo trạng thái - chỉ đếm dòng đại diện. */
  async countByStatus() {
    const rows = await FaqQuestion.findAll({
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      where: { duplicate_of: null, withdrawn_at: null },
      group: ['status'],
      raw: true
    });

    const map = {};
    FaqQuestion.STATUS_VALUES.forEach(s => { map[s] = 0; });
    rows.forEach(r => { map[r.status] = Number(r.total) || 0; });
    return map;
  }

  /**
   * Những nhóm ĐÃ CHẠM NGƯỠNG mà chưa được xử lý.
   *
   * Đây chính là danh sách "Need Review" của đề bài. Ngưỡng do service truyền
   * xuống chứ không đọc cấu hình ở đây - repository không biết cấu hình là gì.
   */
  async findNeedingReview(threshold, { limit = 50 } = {}) {
    return FaqQuestion.findAll({
      where: {
        duplicate_of: null,
        withdrawn_at: null,
        times_asked: { [Op.gte]: threshold },
        converted_faq_id: null,
        status: { [Op.in]: [FaqQuestion.STATUS.PENDING, FaqQuestion.STATUS.REVIEWING] }
      },
      order: [['times_asked', 'DESC']],
      limit
    });
  }

  // ------------------------------------------------------------------
  // 6. CHỐNG SPAM
  // ------------------------------------------------------------------

  /**
   * Số câu hỏi một IP đã gửi kể từ `since`.
   *
   * Đếm cả dòng đã xoá mềm (paranoid: false): xoá một câu hỏi rác không được cấp
   * thêm lượt gửi cho người vừa gửi nó.
   */
  async countByIpSince(ip, since) {
    if (!ip) return 0;
    return FaqQuestion.count({
      where: { ip_address: ip, created_at: { [Op.gte]: since } },
      paranoid: false
    });
  }

  async countByUserSince(userId, since) {
    if (!userId) return 0;
    return FaqQuestion.count({
      where: { user_id: userId, created_at: { [Op.gte]: since } },
      paranoid: false
    });
  }

  /**
   * Mã phiếu LỚN NHẤT đã cấp cho một ngày, ví dụ 'QN-20260808-'.
   *
   * Suy số thứ tự từ CHÍNH cột ticket_number chứ không từ phép đếm số dòng trong
   * ngày - cùng hai lý do đã ghi ở feedback/contact repository: mốc UTC lệch với
   * tiền tố ngày theo giờ máy chủ, và lần thử lại sau va chạm phải ra số MỚI.
   *
   * Đọc cả dòng đã xoá mềm để không bao giờ cấp lại một mã đã từng dùng.
   */
  async findLastTicketForPrefix(prefix) {
    const row = await FaqQuestion.findOne({
      attributes: ['ticket_number'],
      where: { ticket_number: { [Op.like]: `${prefix}%` } },
      order: [['ticket_number', 'DESC']],
      paranoid: false,
      raw: true
    });
    return row ? row.ticket_number : null;
  }
}

module.exports = new FaqQuestionRepository();
