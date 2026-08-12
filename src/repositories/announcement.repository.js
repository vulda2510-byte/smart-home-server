'use strict';
const { Op } = require('sequelize');
const {
  sequelize, Announcement, AnnouncementRecipient, User, UserProfile, UserSubscription
} = require('../models');

/**
 * TẦNG TRUY VẤN DUY NHẤT của module Announcement.
 *
 * Cấu trúc bám đúng contest.repository / tip.repository: cùng chữ ký
 * findAll(filters, scope), `scope` do service dựng từ quyền người xem và KHÔNG
 * nhận trực tiếp từ query string, cùng cách phân trang.
 *
 * Repository KHÔNG chứa quy tắc nghiệp vụ: nó không biết ai được gửi gì, hạn
 * mức bao nhiêu hay khi nào thông báo hết hạn - chỉ biết cách đọc/ghi bảng.
 */
class AnnouncementRepository {
  constructor() {
    this.senderInclude = {
      model: User,
      as: 'sender',
      attributes: ['id', 'username', 'email', 'role'],
      required: false,
      include: [{ model: UserProfile, as: 'profile', attributes: ['first_name', 'last_name', 'avatar_url'], required: false }]
    };
  }

  async runInTransaction(handler) {
    return sequelize.transaction(handler);
  }

  // ------------------------------------------------------------------
  // 1. HỘP THÔNG BÁO CỦA MỘT NGƯỜI (chuông ở header + trang Profile)
  // ------------------------------------------------------------------

  /**
   * Điều kiện chung cho HỘP THƯ TRÊN WEB.
   *
   * Bản ghi có delivered_channel = 'email' là BIÊN LAI gửi thư, không phải một
   * thông báo trên web: admin chọn kênh "Email" nghĩa là chỉ gửi thư. Loại nó
   * ra ở đây - một chỗ duy nhất - để danh sách, bộ đếm chuông và thẻ Overview
   * không thể đếm lệch nhau.
   */
  websiteInboxWhere(userId) {
    return { user_id: userId, delivered_channel: { [Op.ne]: 'email' } };
  }

  /**
   * Danh sách thông báo một người nhận được.
   *
   * SẮP XẾP: chưa đọc lên trước, rồi mới đến mới nhất - đúng yêu cầu
   * "Unread must appear first. Newest first." Xếp ngay trong SQL để phân trang
   * không bao giờ trả về thứ tự khác với thứ tự hiển thị.
   */
  async findInbox(userId, { readState = 'all', type = '', page = 1, limit = 20 } = {}) {
    const where = { ...this.websiteInboxWhere(userId) };
    if (readState === 'unread') where.read_at = null;
    if (readState === 'read') where.read_at = { [Op.ne]: null };

    const announcementWhere = { status: Announcement.STATUS.PUBLISHED };
    if (type) announcementWhere.type = type;

    const parsedLimit = parseInt(limit, 10);
    const offset = (parseInt(page, 10) - 1) * parsedLimit;

    return AnnouncementRecipient.findAndCountAll({
      where,
      include: [{
        model: Announcement,
        as: 'announcement',
        required: true,
        where: announcementWhere,
        include: [this.senderInclude]
      }],
      order: [
        // `read_at IS NULL` = 1 với thông báo chưa đọc -> DESC đẩy chúng lên đầu.
        [sequelize.literal('`AnnouncementRecipient`.`read_at` IS NULL'), 'DESC'],
        [{ model: Announcement, as: 'announcement' }, 'published_at', 'DESC'],
        ['created_at', 'DESC']
      ],
      limit: parsedLimit,
      offset,
      distinct: true
    });
  }

  async countUnread(userId) {
    return AnnouncementRecipient.count({
      where: { ...this.websiteInboxWhere(userId), read_at: null },
      include: [{
        model: Announcement,
        as: 'announcement',
        required: true,
        where: { status: Announcement.STATUS.PUBLISHED }
      }]
    });
  }

  /** Đếm đã đọc / chưa đọc trong một lượt cho thẻ Overview. */
  async countInboxByReadState(userId) {
    const rows = await AnnouncementRecipient.findAll({
      attributes: [
        [sequelize.literal('CASE WHEN `AnnouncementRecipient`.`read_at` IS NULL THEN 1 ELSE 0 END'), 'is_unread'],
        [sequelize.fn('COUNT', sequelize.col('AnnouncementRecipient.id')), 'total']
      ],
      where: this.websiteInboxWhere(userId),
      include: [{
        model: Announcement,
        as: 'announcement',
        attributes: [],
        required: true,
        where: { status: Announcement.STATUS.PUBLISHED }
      }],
      group: ['is_unread'],
      raw: true
    });

    const out = { unread: 0, read: 0 };
    rows.forEach(row => {
      const total = Number(row.total) || 0;
      if (Number(row.is_unread) === 1) out.unread += total;
      else out.read += total;
    });
    return out;
  }

  /** Một dòng người nhận CỦA CHÍNH người dùng - dùng cho đọc / xoá. */
  async findRecipient(recipientId, userId) {
    return AnnouncementRecipient.findOne({
      where: { id: recipientId, user_id: userId },
      include: [{ model: Announcement, as: 'announcement', include: [this.senderInclude] }]
    });
  }

  async markRead(recipientId, userId, readAt) {
    const [updated] = await AnnouncementRecipient.update(
      { read_at: readAt },
      { where: { id: recipientId, user_id: userId, read_at: null } }
    );
    return updated > 0;
  }

  async markAllRead(userId, readAt) {
    const ids = await AnnouncementRecipient.findAll({
      attributes: ['id'],
      where: { ...this.websiteInboxWhere(userId), read_at: null },
      include: [{
        model: Announcement, as: 'announcement', attributes: [], required: true,
        where: { status: Announcement.STATUS.PUBLISHED }
      }],
      raw: true
    });
    if (ids.length === 0) return 0;

    const [updated] = await AnnouncementRecipient.update(
      { read_at: readAt },
      { where: { id: { [Op.in]: ids.map(r => r.id) } } }
    );
    return updated;
  }

  /** Xoá thủ công: chỉ soft-delete dòng NGƯỜI NHẬN, nội dung gốc giữ nguyên. */
  async deleteRecipient(recipientId, userId) {
    const removed = await AnnouncementRecipient.destroy({
      where: { id: recipientId, user_id: userId }
    });
    return removed > 0;
  }

  // ------------------------------------------------------------------
  // 2. NỘI DUNG THÔNG BÁO
  // ------------------------------------------------------------------

  async create(data, transaction = null) {
    return Announcement.create(data, { transaction });
  }

  async findById(id, transaction = null) {
    return Announcement.findOne({
      where: { id },
      include: [
        this.senderInclude,
        { model: User, as: 'reviewer', attributes: ['id', 'username'], required: false },
        { model: User, as: 'targetUser', attributes: ['id', 'username'], required: false }
      ],
      transaction
    });
  }

  async update(id, data, transaction = null) {
    await Announcement.update(data, { where: { id }, transaction });
    return transaction ? null : this.findById(id);
  }

  async delete(id) {
    const removed = await Announcement.destroy({ where: { id } });
    return removed > 0;
  }

  // ------------------------------------------------------------------
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.5)
  //
  //     CHỈ LƯU TRỮ. Không hàm nào ở đây quyết định KHI NÀO một thông báo được
  //     xoá, khôi phục hay xoá vĩnh viễn - đó là việc của
  //     announcementLifecycle.adapter.
  // ------------------------------------------------------------------

  /** Nạp một thông báo KỂ CẢ khi đã xoá mềm - Thùng rác chỉ chứa những dòng đó. */
  async findByIdIncludingDeleted(id) {
    return Announcement.findByPk(id, { paranoid: false });
  }

  /** Đọc NHIỀU thông báo theo id, kể cả dòng đã xoá mềm - một truy vấn cho cả trang. */
  async findByIdsIncludingDeleted(ids) {
    if (!ids || !ids.length) return [];
    return Announcement.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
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

  /**
   * Vào Thùng rác: CHỈ xoá mềm thông báo, KHÔNG đụng `announcement_recipients`.
   *
   * Không cần đụng, và cũng không được đụng. Hộp thư đọc qua JOIN BẮT BUỘC tới
   * `announcements` (required: true) trên một model paranoid, nên thông báo vừa
   * vào Thùng rác đã tự biến mất khỏi mọi hộp thư và mọi bộ đếm chưa đọc. Giữ
   * nguyên các dòng người nhận là điều kiện để KHÔI PHỤC trả lại đúng trạng thái
   * đã đọc / chưa đọc của từng người - xoá chúng đi thì khôi phục sẽ dựng lại
   * một hộp thư sai sự thật.
   */
  async softDelete(id, options = {}) {
    return Announcement.destroy({ where: { id }, transaction: options.transaction });
  }

  async restoreRow(id, options = {}) {
    return Announcement.restore({ where: { id }, transaction: options.transaction });
  }

  /**
   * XOÁ THẬT. `announcement_recipients.announcement_id` có khoá ngoại
   * ON DELETE CASCADE nên MySQL tự dọn các dòng người nhận.
   */
  async hardDelete(id, options = {}) {
    return Announcement.destroy({
      where: { id }, force: true, transaction: options.transaction
    });
  }

  /** Số người nhận của một thông báo - phục vụ metadata sự kiện, không quyết định gì. */
  async countRecipients(id) {
    return AnnouncementRecipient.count({ where: { announcement_id: id }, paranoid: false });
  }

  /** Danh sách theo trạng thái vòng đời - phục vụ Thùng rác. */
  async findByLifecycleState(state) {
    return Announcement.findAll({
      where: { lifecycle_state: state },
      paranoid: false,
      order: [['updated_at', 'DESC']]
    });
  }

  /**
   * Danh sách nội dung, dùng chung cho "Sent / Pending / Rejected" của người
   * dùng và cho hàng chờ duyệt của admin. Phạm vi do `scope` quyết định.
   */
  async findAll(filters = {}, scope = {}) {
    const { page = 1, limit = 20, search = '', sort = 'newest' } = filters;
    const where = {};

    // Phạm vi bắt buộc (service dựng, client không đặt được).
    if (scope.senderId) where.sender_id = scope.senderId;
    if (scope.status) where.status = scope.status;
    if (scope.statusIn) where.status = { [Op.in]: scope.statusIn };
    if (scope.type) where.type = scope.type;
    if (scope.isAutomatic !== undefined) where.is_automatic = scope.isAutomatic;
    if (scope.channel) where.channel = scope.channel;
    if (scope.audience) where.audience = scope.audience;

    if (search) {
      where[Op.or] = [
        { title: { [Op.like]: `%${search}%` } },
        { content: { [Op.like]: `%${search}%` } }
      ];
    }

    const parsedLimit = parseInt(limit, 10);
    const offset = (parseInt(page, 10) - 1) * parsedLimit;
    const order = sort === 'oldest' ? [['created_at', 'ASC']] : [['created_at', 'DESC']];

    return Announcement.findAndCountAll({
      where,
      include: [this.senderInclude],
      order,
      limit: parsedLimit,
      offset,
      distinct: true
    });
  }

  /** Đếm theo trạng thái - một truy vấn cho cả sáu thẻ Overview. */
  async countByStatus(scope = {}) {
    const where = {};
    if (scope.senderId) where.sender_id = scope.senderId;
    if (scope.isAutomatic !== undefined) where.is_automatic = scope.isAutomatic;

    const rows = await Announcement.findAll({
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      where,
      group: ['status'],
      raw: true
    });

    const out = {};
    rows.forEach(row => { out[row.status] = Number(row.total) || 0; });
    return out;
  }

  /**
   * Số thông báo một người đã GỬI kể từ một mốc thời gian.
   *
   * Đếm thẳng trên bảng announcements thay vì nuôi một bộ đếm riêng trong
   * daily_limits: bộ đếm rời luôn có nguy cơ lệch với dữ liệu thật, còn ở đây
   * con số hạn mức và con số hiển thị chắc chắn là một.
   */
  async countBySenderSince(senderId, since, { type = null } = {}) {
    const where = {
      sender_id: senderId,
      created_at: { [Op.gte]: since }
    };
    if (type) where.type = type;
    return Announcement.count({ where });
  }

  // ------------------------------------------------------------------
  // 3. PHÁT HÀNH (fan-out) & TUỲ CHỌN NHẬN
  // ------------------------------------------------------------------

  /**
   * Người dùng đủ điều kiện nhận, kèm hai cờ tuỳ chọn.
   *
   * Chỉ tài khoản đang hoạt động: tài khoản pending / suspended / banned không
   * nhận thông báo. Người CHƯA có user_profiles vẫn được nhận (mặc định BẬT) -
   * `required: false` chính là chỗ bảo đảm điều đó.
   */
  async findDeliveryTargets({ audience, role = null, userId = null }) {
    const where = { account_status: 'active' };
    if (audience === Announcement.AUDIENCE.USER) {
      if (!userId) return [];
      where.id = userId;
      delete where.account_status; // thông báo cá nhân vẫn tới người đang chờ duyệt
    } else if (audience === Announcement.AUDIENCE.ROLE) {
      if (!role) return [];
      where.role = role;
    }

    return User.findAll({
      where,
      attributes: ['id', 'email', 'username'],
      include: [{
        model: UserProfile,
        as: 'profile',
        attributes: ['allow_website_announcements', 'allow_email_announcements'],
        required: false
      }],
      raw: false
    });
  }

  async bulkCreateRecipients(rows, transaction = null) {
    if (!rows || rows.length === 0) return [];
    return AnnouncementRecipient.bulkCreate(rows, {
      transaction,
      // Phát hành lại một thông báo không được nhân đôi hộp thư của ai.
      ignoreDuplicates: true
    });
  }

  async markRecipientEmailed(recipientId, sentAt) {
    await AnnouncementRecipient.update({ email_sent_at: sentAt }, { where: { id: recipientId } });
  }

  async findRecipientsByAnnouncement(announcementId) {
    return AnnouncementRecipient.findAll({
      where: { announcement_id: announcementId },
      include: [{ model: User, as: 'user', attributes: ['id', 'email', 'username'] }]
    });
  }

  async countRecipients(announcementId) {
    return AnnouncementRecipient.count({ where: { announcement_id: announcementId } });
  }

  /** Số người đã đọc - dùng cho cột "Read" ở bảng quản trị. */
  async countReadRecipients(announcementId) {
    return AnnouncementRecipient.count({
      where: { announcement_id: announcementId, read_at: { [Op.ne]: null } }
    });
  }

  // ------------------------------------------------------------------
  // 4. TUỲ CHỌN CỦA NGƯỜI DÙNG
  // ------------------------------------------------------------------

  async findSettings(userId) {
    return UserProfile.findOne({
      where: { user_id: userId },
      attributes: ['id', 'user_id', 'allow_website_announcements', 'allow_email_announcements']
    });
  }

  /**
   * Ghi tuỳ chọn. Người dùng chưa có hồ sơ thì tạo mới - trang Settings phải
   * lưu được ngay cả với tài khoản vừa đăng ký.
   */
  async saveSettings(userId, data) {
    const existing = await UserProfile.findOne({ where: { user_id: userId } });
    if (existing) {
      await existing.update(data);
      return existing;
    }
    return UserProfile.create({ user_id: userId, ...data });
  }

  // ------------------------------------------------------------------
  // 5. HẠN LƯU TRỮ & NHẮC ĐỌC
  // ------------------------------------------------------------------

  /**
   * Thông báo đã quá hạn lưu trữ.
   * Xoá cả dòng người nhận trước rồi mới xoá nội dung, để không còn dòng mồ côi
   * trỏ vào bản ghi đã xoá (cùng khuôn với deleteWithChildren của Contest).
   */
  async purgeExpired(now) {
    const expired = await Announcement.findAll({
      attributes: ['id'],
      where: { expires_at: { [Op.ne]: null, [Op.lte]: now } },
      raw: true
    });
    if (expired.length === 0) return 0;

    const ids = expired.map(r => r.id);
    return this.runInTransaction(async (t) => {
      await AnnouncementRecipient.destroy({
        where: { announcement_id: { [Op.in]: ids } }, force: true, transaction: t
      });
      return Announcement.destroy({
        where: { id: { [Op.in]: ids } }, force: true, transaction: t
      });
    });
  }

  /**
   * Thông báo CHƯA ĐỌC sắp hết hạn và chưa từng được nhắc.
   * Trả về kèm nội dung để service dựng lời nhắc mà không phải truy vấn lại.
   */
  async findUnreadNeedingReminder(publishedBefore, limit = 200) {
    return AnnouncementRecipient.findAll({
      where: { read_at: null, reminded_at: null },
      include: [{
        model: Announcement,
        as: 'announcement',
        required: true,
        where: {
          status: Announcement.STATUS.PUBLISHED,
          published_at: { [Op.ne]: null, [Op.lte]: publishedBefore }
        }
      }],
      limit
    });
  }

  async markReminded(recipientIds, at) {
    if (!recipientIds || recipientIds.length === 0) return 0;
    const [updated] = await AnnouncementRecipient.update(
      { reminded_at: at },
      { where: { id: { [Op.in]: recipientIds } } }
    );
    return updated;
  }

  /** Gói thành viên sắp hết hạn - nguồn cho thông báo tự động "expires soon". */
  async findSubscriptionsExpiringBetween(from, to) {
    return UserSubscription.findAll({
      where: {
        status: 'active',
        end_date: { [Op.ne]: null, [Op.gt]: from, [Op.lte]: to }
      },
      attributes: ['id', 'user_id', 'end_date', 'plan_id']
    });
  }

  /**
   * Đã có thông báo nào sinh ra từ đúng nguồn này chưa.
   * Chốt chặn chống trùng cho MỌI thông báo tự động - gọi lại hook bao nhiêu
   * lần cũng chỉ có một thông báo.
   */
  async existsForSource(sourceType, sourceId, { type = null, audienceUserId = null } = {}) {
    const where = { source_type: sourceType, source_id: String(sourceId) };
    if (type) where.type = type;
    if (audienceUserId) where.audience_user_id = audienceUserId;
    const found = await Announcement.count({ where });
    return found > 0;
  }

  /**
   * Mọi dòng thông báo sinh ra từ CÙNG một nguồn (vd một hạng giải cụ thể của
   * một cuộc thi). Dùng cho Contest Winner Announcement (Sprint 5): mỗi người
   * nhận là một dòng riêng cùng chung source_id, nên "xem trước" / "phát hành"
   * / "thay giải" đều phải thao tác trên CẢ LÔ chứ không phải một dòng.
   */
  async findAllForSource(sourceType, sourceId) {
    return Announcement.findAll({
      where: { source_type: sourceType, source_id: String(sourceId) },
      order: [['created_at', 'ASC']]
    });
  }
}

module.exports = new AnnouncementRepository();
