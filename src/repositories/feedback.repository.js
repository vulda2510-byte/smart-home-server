'use strict';
const { Op } = require('sequelize');
const { sequelize, Feedback, User, UserProfile } = require('../models');

/**
 * TẦNG TRUY VẤN DUY NHẤT của module Feedback.
 *
 * Cùng chữ ký findAll(filters, scope) như contest / announcement / hallOfFame
 * repository: `scope` do SERVICE dựng từ quyền người xem và không bao giờ nhận
 * thẳng từ query string, nên không một tham số URL nào mở rộng được phạm vi
 * dữ liệu trả về.
 *
 * Repository KHÔNG chứa quy tắc nghiệp vụ: nó không biết 24 giờ là gì, ai được
 * đổi trạng thái hay khi nào gửi email - chỉ biết đọc/ghi bảng.
 */
class FeedbackRepository {
  constructor() {
    this.userInclude = {
      model: User,
      as: 'user',
      attributes: ['id', 'username', 'email', 'role'],
      required: false,
      include: [{
        model: UserProfile,
        as: 'profile',
        attributes: ['first_name', 'last_name', 'avatar_url', 'phone', 'allow_email_announcements'],
        required: false
      }]
    };

    this.responderInclude = {
      model: User,
      as: 'responder',
      attributes: ['id', 'username'],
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
    return Feedback.create(data, options);
  }

  async update(id, patch) {
    await Feedback.update(patch, { where: { id } });
    return this.findById(id);
  }

  /** Cập nhật hàng loạt - dùng cho Bulk Actions của khu quản trị. */
  async updateMany(ids, patch) {
    const [count] = await Feedback.update(patch, { where: { id: { [Op.in]: ids } } });
    return count;
  }

  /** Xoá mềm (paranoid). Dữ liệu vẫn nằm trong bảng. */
  // ------------------------------------------------------------------
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.4)
  //
  //     CHỈ LƯU TRỮ. Không hàm nào ở đây quyết định KHI NÀO một phiếu góp ý
  //     được xoá hay khôi phục - đó là việc của adapter.
  //
  //     KHÔNG có hardDelete(): phiếu góp ý không bao giờ bị xoá vĩnh viễn
  //     (Sprint A Quyết định 12). Không viết hàm đó ra là cách chắc chắn nhất
  //     để không ai lỡ gọi nó.
  // ------------------------------------------------------------------

  /** Nạp một dòng KỂ CẢ khi đã xoá mềm - Thùng rác chỉ chứa những dòng đó. */
  async findByIdIncludingDeleted(id) {
    return Feedback.findByPk(id, { paranoid: false });
  }

  /** Đọc NHIỀU góp ý theo id, kể cả dòng đã xoá mềm - một truy vấn cho cả trang. */
  async findByIdsIncludingDeleted(ids) {
    if (!ids || !ids.length) return [];
    return Feedback.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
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
    return Feedback.destroy({ where: { id }, transaction: options.transaction });
  }

  async restoreRow(id, options = {}) {
    return Feedback.restore({ where: { id }, transaction: options.transaction });
  }

  /** Danh sách theo trạng thái vòng đời - phục vụ Thùng rác. */
  async findByLifecycleState(state) {
    return Feedback.findAll({
      where: { lifecycle_state: state },
      paranoid: false,
      order: [['updated_at', 'DESC']]
    });
  }

  async softDeleteMany(ids) {
    return Feedback.destroy({ where: { id: { [Op.in]: ids } } });
  }

  // ------------------------------------------------------------------
  // 2. ĐỌC MỘT DÒNG
  // ------------------------------------------------------------------

  async findById(id) {
    return Feedback.findByPk(id, {
      include: [this.userInclude, this.responderInclude]
    });
  }

  /** Dòng của CHÍNH người dùng - dùng cho thao tác rút lại. */
  async findOwnedById(id, userId) {
    return Feedback.findOne({
      where: { id, user_id: userId },
      include: [this.responderInclude]
    });
  }

  async findByTicket(ticketNumber) {
    return Feedback.findOne({ where: { ticket_number: ticketNumber } });
  }

  // ------------------------------------------------------------------
  // 3. DANH SÁCH + BỘ LỌC + PHÂN TRANG
  // ------------------------------------------------------------------

  /**
   * Dựng mệnh đề WHERE từ bộ lọc người dùng chọn và phạm vi service ép.
   *
   * Tách riêng khỏi findAll để thống kê (`summarize`) đếm trên ĐÚNG tập dòng mà
   * bảng đang hiển thị - nếu hai nơi tự dựng điều kiện riêng thì con số trên
   * thẻ và số dòng trong bảng sẽ lệch nhau khi có bộ lọc.
   */
  buildWhere(filters = {}, scope = {}) {
    const {
      search = '', status = '', rating = '', category = '',
      dateFrom = '', dateTo = '', sender = ''
    } = filters;

    const where = {};
    const and = [];

    // --- Phạm vi bắt buộc: service quyết định, client không đặt được ---
    if (scope.userId) where.user_id = scope.userId;
    // Góp ý đã bị người gửi rút lại không xuất hiện trong hộp thư quản trị.
    if (scope.excludeWithdrawn) where.withdrawn_at = null;
    // Trang Profile không bao giờ hiển thị góp ý bị đánh dấu spam.
    if (scope.hideSpam) where.status = { [Op.ne]: Feedback.STATUS.SPAM };

    // --- Bộ lọc người dùng chọn ---
    if (status) where.status = status;
    if (rating) where.rating = parseInt(rating, 10);
    if (category) where.category = category;

    // Khách / thành viên.
    if (sender === 'guest') where.user_id = null;
    if (sender === 'member') where.user_id = { [Op.ne]: null };

    // Khoảng ngày gửi. dateTo tính TRỌN ngày được chọn (đến 23:59:59), nếu
    // không thì chọn cùng một ngày cho cả hai ô sẽ luôn ra rỗng.
    // Khoá của mệnh đề này là SYMBOL (Op.gte / Op.lte), mà Object.keys() không
    // nhìn thấy symbol - dùng nó để kiểm tra "có lọc ngày không" sẽ luôn ra 0
    // và bộ lọc ngày âm thầm không có tác dụng. Theo dõi bằng cờ tường minh.
    const createdRange = {};
    let hasDateFilter = false;
    if (dateFrom) { createdRange[Op.gte] = new Date(`${dateFrom}T00:00:00`); hasDateFilter = true; }
    if (dateTo) { createdRange[Op.lte] = new Date(`${dateTo}T23:59:59.999`); hasDateFilter = true; }
    if (hasDateFilter) where.created_at = createdRange;

    /**
     * Từ khoá: mã phiếu, nội dung, tên/email khách, và tên/email thành viên.
     *
     * Phần thành viên dùng subquery IN chứ không JOIN: JOIN sẽ nhân bản dòng và
     * làm hỏng cả count lẫn limit (cùng bài học với contest.repository).
     */
    if (search) {
      const like = sequelize.escape(`%${search}%`);
      and.push({
        [Op.or]: [
          { ticket_number: { [Op.like]: `%${search}%` } },
          { message: { [Op.like]: `%${search}%` } },
          { guest_name: { [Op.like]: `%${search}%` } },
          { guest_email: { [Op.like]: `%${search}%` } },
          sequelize.literal(
            '`Feedback`.`user_id` IN (SELECT u.id FROM users u '
            + 'LEFT JOIN user_profiles up ON up.user_id = u.id '
            + `WHERE u.deleted_at IS NULL AND (u.username LIKE ${like} `
            + `OR u.email LIKE ${like} `
            + `OR up.first_name LIKE ${like} OR up.last_name LIKE ${like}))`
          )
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
      rating_high: [['rating', 'DESC'], ['created_at', 'DESC']],
      rating_low: [['rating', 'ASC'], ['created_at', 'DESC']],
      updated: [['updated_at', 'DESC']]
    };

    return Feedback.findAndCountAll({
      where: this.buildWhere(filters, scope),
      include: [this.userInclude, this.responderInclude],
      order: orders[sort] || orders.newest,
      limit: parsedLimit,
      offset: (parsedPage - 1) * parsedLimit,
      distinct: true
    });
  }

  // ------------------------------------------------------------------
  // 4. THỐNG KÊ
  // ------------------------------------------------------------------

  /**
   * Tổng số, điểm trung bình, phân bố trạng thái và phân bố danh mục.
   *
   * Ba truy vấn gộp (COUNT/AVG + GROUP BY status + GROUP BY category) thay vì
   * đọc hết bảng rồi cộng trong JavaScript: số lượng góp ý chỉ có tăng, và
   * cộng ở tầng ứng dụng sẽ hỏng ngay khi bảng lớn lên.
   */
  async summarize(filters = {}, scope = {}) {
    const where = this.buildWhere(filters, scope);

    const [totals, byStatus, byCategory] = await Promise.all([
      Feedback.findOne({
        attributes: [
          [sequelize.fn('COUNT', sequelize.col('id')), 'total'],
          [sequelize.fn('AVG', sequelize.col('rating')), 'average_rating']
        ],
        where,
        raw: true
      }),
      Feedback.findAll({
        attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
        where,
        group: ['status'],
        raw: true
      }),
      Feedback.findAll({
        attributes: ['category', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
        where,
        group: ['category'],
        raw: true
      })
    ]);

    return { totals, byStatus, byCategory };
  }

  /**
   * Số góp ý nhận được kể từ một mốc thời gian - dùng cho thẻ "Tuần này" và
   * "Tháng này". Đếm bằng SQL, không tải dòng nào về.
   */
  async countSince(since, filters = {}, scope = {}) {
    const where = this.buildWhere(filters, scope);
    const existing = where.created_at || {};
    return Feedback.count({
      where: { ...where, created_at: { ...existing, [Op.gte]: since } }
    });
  }

  // ------------------------------------------------------------------
  // 5. CHỐNG SPAM
  // ------------------------------------------------------------------

  /**
   * Số góp ý một địa chỉ IP đã gửi kể từ `since`.
   *
   * Đếm cả dòng đã xoá mềm (paranoid: false): xoá một góp ý rác không được cấp
   * thêm lượt gửi cho người vừa gửi nó.
   */
  async countByIpSince(ip, since) {
    if (!ip) return 0;
    return Feedback.count({
      where: { ip_address: ip, created_at: { [Op.gte]: since } },
      paranoid: false
    });
  }

  /** Số góp ý một tài khoản đã gửi kể từ `since`. */
  async countByUserSince(userId, since) {
    if (!userId) return 0;
    return Feedback.count({
      where: { user_id: userId, created_at: { [Op.gte]: since } },
      paranoid: false
    });
  }

  /**
   * Mã phiếu LỚN NHẤT đã cấp cho một ngày, ví dụ 'FB-20260803-'.
   *
   * Suy số thứ tự từ CHÍNH cột ticket_number chứ không từ phép đếm số dòng
   * created_at trong ngày. Hai lý do:
   *   - created_at là mốc UTC còn tiền tố ngày sinh theo giờ máy chủ, nên quanh
   *     nửa đêm phép đếm rơi vào ngày khác và trả về số đã dùng rồi.
   *   - khi có va chạm, lần thử lại phải ra số MỚI. Phép đếm cho lại đúng con
   *     số cũ (dòng gây va chạm đã nằm sẵn trong đó), nên vòng thử lại quay
   *     vòng vô ích; MAX thì tự tăng vì dòng vừa chèn đã nâng giá trị lớn nhất.
   *
   * Đọc cả dòng đã xoá mềm (paranoid: false) để không bao giờ cấp lại một mã
   * đã từng dùng.
   */
  async findLastTicketForPrefix(prefix) {
    const row = await Feedback.findOne({
      attributes: ['ticket_number'],
      where: { ticket_number: { [Op.like]: `${prefix}%` } },
      order: [['ticket_number', 'DESC']],
      paranoid: false,
      raw: true
    });
    return row ? row.ticket_number : null;
  }
}

module.exports = new FeedbackRepository();
