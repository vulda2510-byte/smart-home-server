'use strict';
const { Op } = require('sequelize');
const { sequelize, Contact, User, UserProfile } = require('../models');

/**
 * TẦNG TRUY VẤN DUY NHẤT của module Contact.
 *
 * Cùng chữ ký findAll(filters, scope) như contest / announcement / feedback
 * repository: `scope` do SERVICE dựng từ quyền người xem và không bao giờ nhận
 * thẳng từ query string, nên không một tham số URL nào mở rộng được phạm vi dữ
 * liệu trả về.
 *
 * Repository KHÔNG chứa quy tắc nghiệp vụ: nó không biết 24 giờ là gì, ai được
 * đổi trạng thái hay khi nào gửi email - chỉ biết đọc/ghi bảng.
 */
class ContactRepository {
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
    return Contact.create(data, options);
  }

  async update(id, patch) {
    await Contact.update(patch, { where: { id } });
    return this.findById(id);
  }

  /** Cập nhật hàng loạt - dùng cho Bulk Actions của khu quản trị. */
  async updateMany(ids, patch) {
    const [count] = await Contact.update(patch, { where: { id: { [Op.in]: ids } } });
    return count;
  }

  /** Xoá mềm (paranoid). Dữ liệu vẫn nằm trong bảng. */
  // ------------------------------------------------------------------
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.4)
  //
  //     CHỈ LƯU TRỮ. Không hàm nào ở đây quyết định KHI NÀO một yêu cầu liên hệ
  //     được xoá hay khôi phục - đó là việc của adapter.
  //
  //     KHÔNG có hardDelete(): yêu cầu liên hệ không bao giờ bị xoá vĩnh viễn
  //     (Sprint A Quyết định 12). Không viết hàm đó ra là cách chắc chắn nhất
  //     để không ai lỡ gọi nó.
  // ------------------------------------------------------------------

  /** Nạp một dòng KỂ CẢ khi đã xoá mềm - Thùng rác chỉ chứa những dòng đó. */
  async findByIdIncludingDeleted(id) {
    return Contact.findByPk(id, { paranoid: false });
  }

  /** Đọc NHIỀU yêu cầu liên hệ theo id, kể cả dòng đã xoá mềm - một truy vấn cho cả trang. */
  async findByIdsIncludingDeleted(ids) {
    if (!ids || !ids.length) return [];
    return Contact.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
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
    return Contact.destroy({ where: { id }, transaction: options.transaction });
  }

  async restoreRow(id, options = {}) {
    return Contact.restore({ where: { id }, transaction: options.transaction });
  }

  /** Danh sách theo trạng thái vòng đời - phục vụ Thùng rác. */
  async findByLifecycleState(state) {
    return Contact.findAll({
      where: { lifecycle_state: state },
      paranoid: false,
      order: [['updated_at', 'DESC']]
    });
  }

  async softDeleteMany(ids) {
    return Contact.destroy({ where: { id: { [Op.in]: ids } } });
  }

  // ------------------------------------------------------------------
  // 2. ĐỌC MỘT DÒNG
  // ------------------------------------------------------------------

  async findById(id) {
    return Contact.findByPk(id, {
      include: [this.userInclude, this.responderInclude]
    });
  }

  /** Dòng của CHÍNH người dùng - dùng cho thao tác rút lại. */
  async findOwnedById(id, userId) {
    return Contact.findOne({
      where: { id, user_id: userId },
      include: [this.responderInclude]
    });
  }

  async findByTicket(ticketNumber) {
    return Contact.findOne({ where: { ticket_number: ticketNumber } });
  }

  // ------------------------------------------------------------------
  // 3. DANH SÁCH + BỘ LỌC + PHÂN TRANG
  // ------------------------------------------------------------------

  /**
   * Dựng mệnh đề WHERE từ bộ lọc người dùng chọn và phạm vi service ép.
   *
   * Tách riêng khỏi findAll để thống kê (`summarize`) đếm trên ĐÚNG tập dòng mà
   * bảng đang hiển thị - nếu hai nơi tự dựng điều kiện riêng thì con số trên thẻ
   * và số dòng trong bảng sẽ lệch nhau khi có bộ lọc.
   */
  buildWhere(filters = {}, scope = {}) {
    const {
      search = '', status = '', category = '',
      dateFrom = '', dateTo = '', sender = ''
    } = filters;

    const where = {};
    const and = [];

    // --- Phạm vi bắt buộc: service quyết định, client không đặt được ---
    if (scope.userId) where.user_id = scope.userId;
    // Yêu cầu đã bị người gửi rút lại không xuất hiện trong hộp thư quản trị.
    if (scope.excludeWithdrawn) where.withdrawn_at = null;
    // Trang Profile không bao giờ hiển thị yêu cầu bị đánh dấu spam.
    if (scope.hideSpam) where.status = { [Op.ne]: Contact.STATUS.SPAM };

    // --- Bộ lọc người dùng chọn ---
    if (status) where.status = status;
    if (category) where.category = category;

    // Khách / thành viên.
    if (sender === 'guest') where.user_id = null;
    if (sender === 'member') where.user_id = { [Op.ne]: null };

    // Khoảng ngày gửi. dateTo tính TRỌN ngày được chọn (đến 23:59:59), nếu không
    // thì chọn cùng một ngày cho cả hai ô sẽ luôn ra rỗng.
    // Khoá của mệnh đề này là SYMBOL (Op.gte / Op.lte), mà Object.keys() không
    // nhìn thấy symbol - dùng nó để kiểm tra "có lọc ngày không" sẽ luôn ra 0 và
    // bộ lọc ngày âm thầm không có tác dụng. Theo dõi bằng cờ tường minh.
    const createdRange = {};
    let hasDateFilter = false;
    if (dateFrom) { createdRange[Op.gte] = new Date(`${dateFrom}T00:00:00`); hasDateFilter = true; }
    if (dateTo) { createdRange[Op.lte] = new Date(`${dateTo}T23:59:59.999`); hasDateFilter = true; }
    if (hasDateFilter) where.created_at = createdRange;

    /**
     * Từ khoá: mã phiếu, chủ đề, nội dung, tên/email khách, và tên/email thành
     * viên.
     *
     * Phần thành viên dùng subquery IN chứ không JOIN: JOIN sẽ nhân bản dòng và
     * làm hỏng cả count lẫn limit (cùng bài học với contest.repository).
     */
    if (search) {
      const like = sequelize.escape(`%${search}%`);
      and.push({
        [Op.or]: [
          { ticket_number: { [Op.like]: `%${search}%` } },
          { subject: { [Op.like]: `%${search}%` } },
          { message: { [Op.like]: `%${search}%` } },
          { guest_name: { [Op.like]: `%${search}%` } },
          { guest_email: { [Op.like]: `%${search}%` } },
          sequelize.literal(
            '`Contact`.`user_id` IN (SELECT u.id FROM users u '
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

    // Không có 'rating_high'/'rating_low' như Feedback: Contact không chấm điểm.
    const orders = {
      newest: [['created_at', 'DESC']],
      oldest: [['created_at', 'ASC']],
      updated: [['updated_at', 'DESC']],
      subject: [['subject', 'ASC'], ['created_at', 'DESC']]
    };

    return Contact.findAndCountAll({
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
   * Tổng số, phân bố trạng thái và phân bố chủ đề.
   *
   * Không có AVG như Feedback (Contact không có `rating`). Ba truy vấn gộp thay
   * vì đọc hết bảng rồi cộng trong JavaScript: số lượng yêu cầu chỉ có tăng, và
   * cộng ở tầng ứng dụng sẽ hỏng ngay khi bảng lớn lên.
   */
  async summarize(filters = {}, scope = {}) {
    const where = this.buildWhere(filters, scope);

    const [totals, byStatus, byCategory] = await Promise.all([
      Contact.findOne({
        attributes: [[sequelize.fn('COUNT', sequelize.col('id')), 'total']],
        where,
        raw: true
      }),
      Contact.findAll({
        attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
        where,
        group: ['status'],
        raw: true
      }),
      Contact.findAll({
        attributes: ['category', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
        where,
        group: ['category'],
        raw: true
      })
    ]);

    return { totals, byStatus, byCategory };
  }

  /**
   * Số yêu cầu nhận được kể từ một mốc thời gian - dùng cho thẻ "Tuần này" và
   * "Tháng này". Đếm bằng SQL, không tải dòng nào về.
   */
  async countSince(since, filters = {}, scope = {}) {
    const where = this.buildWhere(filters, scope);
    const existing = where.created_at || {};
    return Contact.count({
      where: { ...where, created_at: { ...existing, [Op.gte]: since } }
    });
  }

  /**
   * Số yêu cầu CHƯA được trả lời - chỉ số vận hành riêng của Contact.
   *
   * Contact là kênh người dùng CHỜ hồi âm (khác Feedback vốn có thể chỉ là góp
   * ý một chiều), nên "còn bao nhiêu phiếu chưa ai trả lời" là con số khu quản
   * trị cần thấy đầu tiên.
   */
  async countAwaitingReply(filters = {}, scope = {}) {
    const where = this.buildWhere(filters, scope);
    return Contact.count({
      where: {
        ...where,
        reply_message: null,
        status: { [Op.notIn]: [Contact.STATUS.SPAM, Contact.STATUS.ARCHIVED] }
      }
    });
  }

  // ------------------------------------------------------------------
  // 5. CHỐNG SPAM
  // ------------------------------------------------------------------

  /**
   * Số yêu cầu một địa chỉ IP đã gửi kể từ `since`.
   *
   * Đếm cả dòng đã xoá mềm (paranoid: false): xoá một yêu cầu rác không được cấp
   * thêm lượt gửi cho người vừa gửi nó.
   */
  async countByIpSince(ip, since) {
    if (!ip) return 0;
    return Contact.count({
      where: { ip_address: ip, created_at: { [Op.gte]: since } },
      paranoid: false
    });
  }

  /** Số yêu cầu một tài khoản đã gửi kể từ `since`. */
  async countByUserSince(userId, since) {
    if (!userId) return 0;
    return Contact.count({
      where: { user_id: userId, created_at: { [Op.gte]: since } },
      paranoid: false
    });
  }

  /**
   * Mã phiếu LỚN NHẤT đã cấp cho một ngày, ví dụ 'CT-20260805-'.
   *
   * Suy số thứ tự từ CHÍNH cột ticket_number chứ không từ phép đếm số dòng
   * created_at trong ngày. Hai lý do:
   *   - created_at là mốc UTC còn tiền tố ngày sinh theo giờ máy chủ, nên quanh
   *     nửa đêm phép đếm rơi vào ngày khác và trả về số đã dùng rồi.
   *   - khi có va chạm, lần thử lại phải ra số MỚI. Phép đếm cho lại đúng con số
   *     cũ (dòng gây va chạm đã nằm sẵn trong đó), nên vòng thử lại quay vòng vô
   *     ích; MAX thì tự tăng vì dòng vừa chèn đã nâng giá trị lớn nhất.
   *
   * Đọc cả dòng đã xoá mềm (paranoid: false) để không bao giờ cấp lại một mã đã
   * từng dùng.
   */
  async findLastTicketForPrefix(prefix) {
    const row = await Contact.findOne({
      attributes: ['ticket_number'],
      where: { ticket_number: { [Op.like]: `${prefix}%` } },
      order: [['ticket_number', 'DESC']],
      paranoid: false,
      raw: true
    });
    return row ? row.ticket_number : null;
  }
}

module.exports = new ContactRepository();
