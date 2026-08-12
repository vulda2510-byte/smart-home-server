'use strict';

const crypto = require('crypto');
const feedbackRepository = require('../repositories/feedback.repository');
// Epic 1, Sprint B Phần 3.4: xoá / khôi phục đi qua nền tảng vòng đời dùng chung.
const lifecycleEngine = require('./lifecycleEngine.service');
const feedbackLifecycleAdapter = require('./feedbackLifecycle.adapter');
const { LifecycleContext, LifecyclePermission } = require('./lifecycleContext');
const { LifecycleEvent } = require('../models');

const LC_STATES = LifecycleEvent.LIFECYCLE_STATES;
const LC_EVENTS = LifecycleEvent.EVENTS;
const recipeService = require('./recipe.service');
const supportEventService = require('./supportEvent.service');
const antiSpamService = require('./antiSpam.service');
const settingService = require('./setting.service');
const mail = require('../config/mail');
const { Feedback } = require('../models');

// Sprint 7 Phần 4: mọi việc GHI LỊCH SỬ và PHÁT THÔNG BÁO đã chuyển sang
// supportEvent.service - dùng chung với Contact. Vì vậy ở file này không còn
// require announcement.service hay Announcement nữa: chỉ còn ĐÚNG MỘT tầng được
// phép gửi thông báo, và đó là điều bảo đảm không có tin nào phát hai lần.
const TICKET_TYPE = supportEventService.TICKET_TYPES.FEEDBACK;
// Tên module dùng trong câu chữ thông báo ("your feedback ...").
const LABEL = 'feedback';

/**
 * ==================================================================
 * FEEDBACK (Sprint 7, Phần 2) - Support Center
 * ==================================================================
 *
 * MA TRẬN QUYỀN
 *   Guest    : GỬI được (qua chống spam). Không xem được gì của người khác.
 *   Free     : gửi + xem góp ý của CHÍNH MÌNH.
 *   Premium  : như Free.
 *   VIP      : như Free.
 *   Admin    : quản lý toàn bộ. KHÔNG tự tạo góp ý - đề bài nói rõ
 *              "Admins do not create Feedback manually", nên service này
 *              không có một nhánh nào cho phép admin gửi thay người khác.
 *
 * BẤT BIẾN
 *   Góp ý chỉ được TẠO, không bao giờ được SỬA. Người gửi chỉ có duy nhất một
 *   hành động: rút lại trong 24 giờ đầu. Vì vậy ở đây không tồn tại hàm
 *   updateOwnFeedback - đó không phải thiếu sót mà là quy tắc.
 *
 * DÙNG LẠI, KHÔNG DỰNG MỚI
 *   - Quyền  : recipeService.resolveViewerAccess (nguồn quyền chung của
 *              Recipe / Tip / Contest / Announcement / Hall of Fame).
 *   - Thông báo + email: announcementService.emit. Tuỳ chọn nhận email của
 *              người dùng đã được deliver() tôn trọng sẵn, nên ở đây KHÔNG có
 *              một dòng nào tự đọc allow_email_announcements.
 *   - Hộp thư hệ thống: config/mail (chỉ dùng cho KHÁCH - người không có tài
 *              khoản thì không thể nhận thông báo trên web).
 */

// --- Chống spam ---------------------------------------------------
// Đề bài loại "Real CAPTCHA provider" khỏi phạm vi, nên thử thách là một phép
// cộng do server sinh và tự ký. Không lưu vào bảng nào và không cần session:
// đáp án nằm ngay trong token, được HMAC bằng JWT_SECRET nên client không sửa
// được. Đây cũng là lý do không có bảng captcha nào ra đời.
// Gia tri mac dinh du phong - nguon that su la settingService.getFeedbackSettings()
// (Sprint 9 Part 4).
const DEFAULT_GUEST_MAX_PER_DAY = 5;
const DEFAULT_MEMBER_MAX_PER_DAY = 10;
const DAY_MS = antiSpamService.DAY_MS;

class FeedbackService {
  // ==================================================================
  // 0. QUYỀN
  // ==================================================================

  /** Dùng lại nguyên vẹn nguồn quyền chung của dự án. */
  async resolveViewerAccess(dbUser) {
    return recipeService.resolveViewerAccess(dbUser);
  }

  /**
   * Access object dùng chung (recipeService.resolveViewerAccess) mang cờ
   * `isAdmin` - KHÔNG mang `role`. Đọc đúng cờ đó thay vì suy lại từ tên vai
   * trò, nếu không quyền ở đây sẽ lệch với Contest / Hall of Fame.
   */
  isAdmin(access) {
    return !!access && access.isAdmin === true;
  }

  assertIsAdmin(access) {
    if (!this.isAdmin(access)) {
      const error = new Error('Only administrators can manage feedback.');
      error.status = 403;
      throw error;
    }
  }

  assertSignedIn(access) {
    if (!access || !access.userId) {
      const error = new Error('Please sign in to view your feedback.');
      error.status = 401;
      throw error;
    }
  }

  // ==================================================================
  // 1. DANH SÁCH LỰA CHỌN (view và validator dùng chung)
  // ==================================================================

  get categories() { return Feedback.CATEGORIES; }
  get categoryValues() { return Feedback.CATEGORY_VALUES; }
  get statusOptions() { return Object.values(Feedback.STATUS); }
  get statusLabels() { return Feedback.STATUS_LABELS; }
  get withdrawWindowHours() { return Feedback.WITHDRAW_WINDOW_HOURS; }
  get supportEmail() { return mail.SUPPORT_EMAIL; }

  async getWithdrawWindowHours() {
    return (await settingService.getSupportSettings()).withdrawWindowHours;
  }

  get sortOptions() {
    return ['newest', 'oldest', 'rating_high', 'rating_low', 'updated'];
  }

  get bulkActions() {
    return ['archive', 'spam', 'delete'];
  }

  categoryLabel(value) {
    const found = Feedback.CATEGORIES.find(c => c.value === value);
    return found ? found.label : 'Other';
  }

  statusLabel(value) {
    return Feedback.STATUS_LABELS[value] || value;
  }

  // ==================================================================
  // 2. CHỐNG SPAM
  // ==================================================================
  //
  // Toàn bộ cơ chế nằm ở antiSpam.service - dùng CHUNG với Contact và FAQ
  // Question Queue. Ở đây chỉ còn lớp vỏ mỏng gắn hạn mức và số đếm của riêng
  // module Feedback.
  //
  // Hai hàm captcha vẫn được phơi ra vì controller đang gọi
  // feedbackService.issueCaptcha(); chuyển tiếp thay vì đổi lời gọi ở nơi khác.

  async issueCaptcha() {
    return antiSpamService.issueCaptcha();
  }

  async verifyCaptcha(token, answer) {
    return antiSpamService.verifyCaptcha(token, answer);
  }

  /**
   * Ba lớp chặn, chạy TRƯỚC khi ghi bất cứ thứ gì.
   *
   * Hạn mức đếm thẳng trên bảng feedbacks chứ không dùng bảng daily_limits: bảng
   * đó khoá theo user_id nên không đếm được KHÁCH - mà khách mới đúng là nguồn
   * spam cần chặn.
   */
  async assertNotSpam({ access, ipAddress, honeypot, captchaToken, captchaAnswer }) {
    const { guestMaxPerDay, memberMaxPerDay } = await settingService.getFeedbackSettings();
    return antiSpamService.assertNotSpam({
      access,
      ipAddress,
      honeypot,
      captchaToken,
      captchaAnswer,
      guestMaxPerDay: guestMaxPerDay ?? DEFAULT_GUEST_MAX_PER_DAY,
      memberMaxPerDay: memberMaxPerDay ?? DEFAULT_MEMBER_MAX_PER_DAY,
      countByIpSince: (ip, since) => feedbackRepository.countByIpSince(ip, since),
      countByUserSince: (userId, since) => feedbackRepository.countByUserSince(userId, since),
      noun: 'feedback submissions'
    });
  }

  // ==================================================================
  // 3. MÃ PHIẾU
  // ==================================================================

  /**
   * FB-YYYYMMDD-NNNNNN, số thứ tự chạy lại từ đầu mỗi ngày.
   *
   * Số thứ tự lấy từ mã phiếu LỚN NHẤT đã cấp trong ngày cộng một. Hai người
   * gửi cùng lúc vẫn có thể cùng nhận một số, nên cột ticket_number có ràng
   * buộc UNIQUE và hàm submit thử lại khi va chạm - lần thử lại chắc chắn ra số
   * mới vì dòng vừa chèn đã nâng giá trị lớn nhất lên.
   */
  ticketPrefix(now = new Date()) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `FB-${y}${m}${d}-`;
  }

  buildTicketNumber(sequence, now = new Date()) {
    return `${this.ticketPrefix(now)}${String(sequence).padStart(6, '0')}`;
  }

  async nextTicketNumber(now = new Date()) {
    const prefix = this.ticketPrefix(now);
    const last = await feedbackRepository.findLastTicketForPrefix(prefix);
    const lastSequence = last ? parseInt(String(last).slice(prefix.length), 10) : 0;
    return this.buildTicketNumber((Number.isNaN(lastSequence) ? 0 : lastSequence) + 1, now);
  }

  // ==================================================================
  // 4. THÔNG TIN KỸ THUẬT
  // ==================================================================

  /**
   * Suy trình duyệt / hệ điều hành / loại thiết bị từ User-Agent.
   *
   * Đủ dùng để lần lỗi và KHÔNG kéo thêm thư viện nào vào dự án. Chuỗi gốc vẫn
   * được lưu nguyên ở user_agent, nên khi cần chính xác hơn thì dữ liệu vẫn còn.
   */
  parseUserAgent(userAgent = '') {
    return antiSpamService.parseUserAgent(userAgent);
  }

  // ==================================================================
  // 5. GỬI GÓP Ý
  // ==================================================================

  normalizeText(value, max) {
    if (value === undefined || value === null) return null;
    const text = String(value).trim();
    if (!text) return null;
    return text.length > max ? text.slice(0, max) : text;
  }

  /**
   * Tạo một góp ý.
   *
   * Thành viên KHÔNG được hỏi lại thông tin liên hệ: mọi giá trị guest_* bị bỏ
   * qua hoàn toàn nếu người gửi đã đăng nhập. Nếu chỉ "ưu tiên tài khoản" thì
   * một request tự chế vẫn gắn được email lạ vào góp ý của người khác.
   */
  async submit(data, access, context = {}) {
    const isGuest = !access || !access.userId;

    await this.assertNotSpam({
      access,
      ipAddress: context.ipAddress,
      honeypot: data.website,
      captchaToken: data.captchaToken,
      captchaAnswer: data.captchaAnswer
    });

    const rating = parseInt(data.rating, 10);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      const error = new Error('Please select a rating between 1 and 5 stars.');
      error.status = 400;
      throw error;
    }

    const category = Feedback.CATEGORY_VALUES.includes(data.category) ? data.category : 'other';

    const message = this.normalizeText(data.message, 20000);
    if (!message || message.length < 10) {
      const error = new Error('Please describe your feedback in at least 10 characters.');
      error.status = 400;
      throw error;
    }

    // Khách bắt buộc để lại tên và email - nếu không thì không có đường trả lời.
    let guestName = null;
    let guestEmail = null;
    let guestPhone = null;
    if (isGuest) {
      guestName = this.normalizeText(data.guestName, 150);
      guestEmail = this.normalizeText(data.guestEmail, 255);
      guestPhone = this.normalizeText(data.guestPhone, 50);

      if (!guestName) {
        const error = new Error('Please enter your name.');
        error.status = 400;
        throw error;
      }
      if (!guestEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(guestEmail)) {
        const error = new Error('Please enter a valid email address.');
        error.status = 400;
        throw error;
      }
    }

    const agent = this.parseUserAgent(context.userAgent);

    const payload = {
      user_id: isGuest ? null : access.userId,
      guest_name: guestName,
      guest_email: guestEmail,
      guest_phone: guestPhone,
      rating,
      category,
      message,
      status: Feedback.STATUS.NEW,
      source_type: this.normalizeText(data.sourceType, 50),
      source_id: this.normalizeText(data.sourceId, 100),
      page_url: this.normalizeText(data.pageUrl || context.pageUrl, 500),
      ip_address: this.normalizeText(context.ipAddress, 45),
      user_agent: this.normalizeText(context.userAgent, 500),
      browser: agent.browser,
      platform: agent.platform,
      device_type: agent.deviceType,
      was_logged_in: !isGuest
    };

    // Mã phiếu có ràng buộc UNIQUE; hai người gửi cùng giây có thể đụng nhau,
    // nên thử lại vài lượt thay vì để người dùng nhận lỗi 500.
    let created = null;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      const now = new Date();
      const ticket = await this.nextTicketNumber(now);
      try {
        created = await feedbackRepository.create({
          id: `fbk-${crypto.randomUUID()}`,
          ticket_number: ticket,
          ...payload
        });
      } catch (error) {
        const isDuplicate = error && (error.name === 'SequelizeUniqueConstraintError'
          || /Duplicate entry/i.test(error.message || ''));
        if (!isDuplicate || attempt === 4) throw error;
      }
    }

    // Lịch sử + biên nhận (Sprint 7, Phần 4).
    //
    // Trước Phần 4, Feedback KHÔNG xác nhận gì khi nhận góp ý - người gửi không
    // có cách nào biết mã phiếu của mình ngoài màn hình vừa hiện. Đề bài Phần 4
    // yêu cầu sự kiện 'Submitted' cho CẢ hai module, nên nay hai bên hành xử
    // giống nhau và dùng chung đúng một đoạn mã.
    await supportEventService.recordSubmitted(TICKET_TYPE, created.id, created.user_id);
    await this.notifyOwner(created, 'submitted');

    return this.presentForOwner(created, await this.getWithdrawWindowHours());
  }

  /**
   * Gửi một thông báo cho NGƯỜI GỬI góp ý.
   *
   * Bọc mỏng quanh supportEventService.notify: nó lo chọn kênh (thành viên ->
   * hộp thư web + email tuỳ chọn; khách -> email) và tự ghi lại dấu vết vào lịch
   * sử. Ở đây chỉ còn việc soạn đúng nội dung cho module Feedback.
   *
   * Mọi lời gọi thông báo của module này PHẢI đi qua đây - đó là thứ giữ cho một
   * sự kiện chỉ sinh ra đúng một tin.
   */
  async notifyOwner(row, kind, extra = {}) {
    if (!row) return null;

    const messages = supportEventService.messages(LABEL, row.ticket_number, extra);
    const message = messages[kind];
    if (!message) return null;

    return supportEventService.notify({
      ticketType: TICKET_TYPE,
      ticketId: row.id,
      userId: row.user_id || null,
      guestEmail: row.guest_email || null,
      title: message.title,
      content: message.content
    });
  }

  // ==================================================================
  // 6. RÚT LẠI (chỉ trong 24 giờ)
  // ==================================================================

  /** Còn bao nhiêu mili-giây nữa thì hết hạn rút lại. */
  withdrawDeadline(createdAt, windowHours = Feedback.WITHDRAW_WINDOW_HOURS) {
    return new Date(new Date(createdAt).getTime() + windowHours * 60 * 60 * 1000);
  }

  canWithdraw(row, windowHours = Feedback.WITHDRAW_WINDOW_HOURS) {
    if (!row || row.withdrawn_at) return false;
    return Date.now() < this.withdrawDeadline(row.created_at, windowHours).getTime();
  }

  async withdraw(id, access) {
    this.assertSignedIn(access);

    const row = await feedbackRepository.findOwnedById(id, access.userId);
    if (!row) {
      const error = new Error('Feedback not found.');
      error.status = 404;
      throw error;
    }
    if (row.withdrawn_at) {
      const error = new Error('This feedback has already been withdrawn.');
      error.status = 409;
      throw error;
    }
    const windowHours = await this.getWithdrawWindowHours();
    if (!this.canWithdraw(row, windowHours)) {
      const error = new Error(
        `Feedback can only be withdrawn within ${windowHours} hours of submission.`
      );
      error.status = 403;
      throw error;
    }

    const updated = await feedbackRepository.update(id, { withdrawn_at: new Date() });
    // Rút lại là hành động của CHÍNH người gửi, nên không phát thông báo ngược
    // lại cho họ - chỉ ghi vào timeline.
    await supportEventService.recordWithdrawn(TICKET_TYPE, id, access.userId);
    return this.presentForOwner(updated, windowHours);
  }

  // ==================================================================
  // 7. TRÌNH BÀY
  // ==================================================================

  plain(row) {
    if (!row) return null;
    return typeof row.toJSON === 'function' ? row.toJSON() : row;
  }

  senderOf(row) {
    const user = row.user || null;
    if (user) {
      const profile = user.profile || null;
      const full = profile ? [profile.first_name, profile.last_name].filter(Boolean).join(' ') : '';
      return {
        type: 'member',
        userId: user.id,
        name: full || user.username,
        username: user.username,
        email: user.email,
        phone: profile ? profile.phone : null,
        role: user.role,
        avatarUrl: profile ? profile.avatar_url : null
      };
    }
    return {
      type: 'guest',
      userId: null,
      name: row.guest_name || 'Guest',
      username: null,
      email: row.guest_email || null,
      phone: row.guest_phone || null,
      role: 'guest',
      avatarUrl: null
    };
  }

  /**
   * Dữ liệu NGƯỜI GỬI được nhìn thấy.
   *
   * Đây là hàng rào duy nhất giữa ghi chú nội bộ / thông tin kỹ thuật và người
   * dùng cuối: hàm này liệt kê từng trường được phép ra ngoài thay vì trải cả
   * dòng rồi xoá bớt - thêm một cột nội bộ vào bảng sẽ không tự lọt ra ngoài.
   */
  presentForOwner(row, windowHours = Feedback.WITHDRAW_WINDOW_HOURS) {
    const plain = this.plain(row);
    if (!plain) return null;

    const withdrawn = !!plain.withdrawn_at;
    return {
      id: plain.id,
      ticketNumber: plain.ticket_number,
      rating: Number(plain.rating),
      category: plain.category,
      categoryLabel: this.categoryLabel(plain.category),
      message: plain.message,
      status: plain.status,
      statusLabel: this.statusLabel(plain.status),
      createdAt: plain.created_at,
      updatedAt: plain.updated_at,
      pageUrl: plain.page_url || null,
      sourceType: plain.source_type || null,
      sourceId: plain.source_id || null,

      // Trạng thái trả lời + bản xem trước của phản hồi.
      hasReply: !!plain.reply_message,
      replyStatus: plain.reply_message ? 'Replied' : 'Awaiting reply',
      reply: plain.reply_message || null,
      replyPreview: plain.reply_message
        ? String(plain.reply_message).slice(0, 160)
          + (String(plain.reply_message).length > 160 ? '…' : '')
        : null,
      repliedAt: plain.replied_at || null,

      isWithdrawn: withdrawn,
      canWithdraw: this.canWithdraw(plain, windowHours),
      withdrawDeadline: this.withdrawDeadline(plain.created_at, windowHours)
    };
  }

  /** Dữ liệu khu QUẢN TRỊ được nhìn thấy - gồm cả thông tin kỹ thuật. */
  presentForAdmin(row, windowHours = Feedback.WITHDRAW_WINDOW_HOURS) {
    const plain = this.plain(row);
    if (!plain) return null;

    const base = this.presentForOwner(plain, windowHours);
    return {
      ...base,
      sender: this.senderOf(plain),
      isGuest: !plain.user_id,
      adminNote: plain.admin_note || null,
      technical: {
        ipAddress: plain.ip_address || null,
        userAgent: plain.user_agent || null,
        browser: plain.browser || null,
        platform: plain.platform || null,
        deviceType: plain.device_type || null,
        pageUrl: plain.page_url || null,
        loginState: plain.was_logged_in ? 'Signed in' : 'Guest'
      },
      repliedBy: plain.responder ? plain.responder.username : null,
      allowedNextStatuses: Feedback.STATUS_FLOW[plain.status] || []
    };
  }

  // ==================================================================
  // 8. TRANG PROFILE (góp ý của chính người dùng)
  // ==================================================================

  async findAllForOwner(filters, access) {
    this.assertSignedIn(access);

    const [{ defaultPageSize }, windowHours] = await Promise.all([
      settingService.getFeedbackSettings(),
      this.getWithdrawWindowHours()
    ]);

    // Phạm vi ép ở server: chỉ dòng của chính người này, và không bao giờ là
    // dòng đã bị đánh dấu spam. Không tham số URL nào đổi được hai điều này.
    const result = await feedbackRepository.findAll(
      { ...filters, limit: filters.limit || defaultPageSize },
      { userId: access.userId, hideSpam: true }
    );

    return {
      count: result.count,
      rows: result.rows.map(row => this.presentForOwner(row, windowHours))
    };
  }

  // ==================================================================
  // 9. KHU QUẢN TRỊ
  // ==================================================================

  adminScope() {
    // Góp ý người gửi đã tự rút lại không nằm trong hộp thư quản trị.
    return { excludeWithdrawn: true };
  }

  async findAllForAdmin(filters, access) {
    this.assertIsAdmin(access);
    const [{ defaultPageSize }, windowHours] = await Promise.all([
      settingService.getFeedbackSettings(),
      this.getWithdrawWindowHours()
    ]);
    const result = await feedbackRepository.findAll(
      { ...filters, limit: filters.limit || defaultPageSize },
      this.adminScope()
    );
    return {
      count: result.count,
      rows: result.rows.map(row => this.presentForAdmin(row, windowHours))
    };
  }

  async getByIdForAdmin(id, access) {
    this.assertIsAdmin(access);
    const row = await feedbackRepository.findById(id);
    if (!row || row.withdrawn_at) {
      const error = new Error('Feedback not found.');
      error.status = 404;
      throw error;
    }
    return this.presentForAdmin(row, await this.getWithdrawWindowHours());
  }

  /**
   * Đổi trạng thái theo ĐÚNG luồng khai báo ở model.
   * Không có nhánh đặc biệt nào cho Spam ở đây: bảng STATUS_FLOW đã cho phép
   * đi thẳng tới 'spam' từ mọi trạng thái.
   */
  async changeStatus(id, status, access) {
    this.assertIsAdmin(access);

    const row = await feedbackRepository.findById(id);
    if (!row) {
      const error = new Error('Feedback not found.');
      error.status = 404;
      throw error;
    }
    if (!Object.values(Feedback.STATUS).includes(status)) {
      const error = new Error('Unknown feedback status.');
      error.status = 400;
      throw error;
    }
    const windowHours = await this.getWithdrawWindowHours();
    if (row.status === status) return this.presentForAdmin(row, windowHours);

    const allowed = Feedback.STATUS_FLOW[row.status] || [];
    if (!allowed.includes(status)) {
      const error = new Error(
        `Feedback cannot move from ${this.statusLabel(row.status)} to ${this.statusLabel(status)}.`
      );
      error.status = 409;
      throw error;
    }

    const updated = await feedbackRepository.update(id, { status });

    await supportEventService.recordStatusChanged(TICKET_TYPE, id, access.userId, row.status, status);

    /**
     * MỘT sự kiện, MỘT thông báo.
     *
     * 'archived' cũng LÀ một lần đổi trạng thái. Nếu phát cả tin "status
     * changed" lẫn tin "archived" thì người dùng nhận hai thư cho cùng một thao
     * tác - đúng thứ Phần 4 cấm. Vì vậy ở đây chỉ chọn MỘT mẫu câu chữ.
     *
     * Chuyển sang 'spam' thì im lặng: nói với người gửi rằng góp ý của họ bị coi
     * là rác vừa vô ích vừa mách nước cho người gửi rác thật.
     */
    if (status !== Feedback.STATUS.SPAM) {
      const kind = status === Feedback.STATUS.ARCHIVED ? 'archived' : 'status_changed';
      await this.notifyOwner(updated, kind, {
        statusLabel: this.statusLabel(status),
        fromLabel: this.statusLabel(row.status)
      });
    }

    return this.presentForAdmin(updated, windowHours);
  }

  /** Ghi chú nội bộ. Không bao giờ lọt vào presentForOwner. */
  async saveNote(id, note, access) {
    this.assertIsAdmin(access);
    const row = await feedbackRepository.findById(id);
    if (!row) {
      const error = new Error('Feedback not found.');
      error.status = 404;
      throw error;
    }
    const text = this.normalizeText(note, 20000);
    const updated = await feedbackRepository.update(id, { admin_note: text });
    // Ghi vào lịch sử với cờ nội bộ (model tự đặt), nên nó hiện trong timeline
    // của ADMIN mà không bao giờ lọt vào timeline của người gửi.
    if (text) await supportEventService.recordNote(TICKET_TYPE, id, access.userId, text);
    return this.presentForAdmin(updated, await this.getWithdrawWindowHours());
  }

  /**
   * Trả lời một góp ý.
   *
   * THÀNH VIÊN: đi qua announcementService.emit với kênh website + email. Tuỳ
   * chọn nhận email của người dùng do deliver() xử lý sẵn - service này không
   * đọc allow_email_announcements, nếu không sẽ có hai nơi cùng quyết định một
   * quy tắc.
   *
   * KHÁCH: không có tài khoản thì không có hộp thư trên web, nên chỉ còn đường
   * email - gửi qua đúng điểm nối config/mail như mọi thư khác của hệ thống.
   *
   * Gửi thông báo hỏng KHÔNG được làm hỏng việc đã lưu phản hồi.
   *
   * NHIỀU CÂU TRẢ LỜI (Sprint 7, Phần 4): mỗi lần trả lời ghi thêm MỘT dòng vào
   * support_events - lịch sử chỉ nối dài, không bao giờ bị ghi đè. Ba cột
   * reply_message / replied_at / replied_by trên bảng feedbacks vẫn được cập
   * nhật nhưng nay mang nghĩa "câu trả lời MỚI NHẤT": chúng là bản rút gọn để
   * bảng danh sách và bộ lọc không phải join sang support_events ở mọi dòng.
   */
  async reply(id, message, access) {
    this.assertIsAdmin(access);

    const row = await feedbackRepository.findById(id);
    if (!row) {
      const error = new Error('Feedback not found.');
      error.status = 404;
      throw error;
    }

    const text = this.normalizeText(message, 20000);
    if (!text) {
      const error = new Error('The reply message cannot be empty.');
      error.status = 400;
      throw error;
    }

    const now = new Date();
    const updated = await feedbackRepository.update(id, {
      reply_message: text,
      replied_at: now,
      replied_by: access.userId,
      // Trả lời xong thì góp ý đang mở coi như đã xử lý; góp ý đã lưu trữ hay
      // đánh dấu spam giữ nguyên trạng thái.
      status: row.status === Feedback.STATUS.NEW || row.status === Feedback.STATUS.IN_PROGRESS
        ? Feedback.STATUS.RESOLVED
        : row.status
    });

    // Lịch sử trước, thông báo sau: nếu việc gửi tin hỏng thì câu trả lời vẫn đã
    // nằm trong lịch sử và admin không phải gõ lại.
    await supportEventService.recordReplied(TICKET_TYPE, id, access.userId, text);
    await this.notifyOwner(updated, 'replied', { reply: text });

    return this.presentForAdmin(updated, await this.getWithdrawWindowHours());
  }

  // ==================================================================
  // 10. THAO TÁC HÀNG LOẠT
  // ==================================================================

  /**
   * Archive / Mark Spam / Soft Delete cho nhiều dòng một lần.
   * Xoá luôn là XOÁ MỀM - dữ liệu đã nhận không bao giờ bị mất khỏi bảng.
   */
  async bulkAction(ids, action, access) {
    this.assertIsAdmin(access);

    const list = Array.isArray(ids) ? ids.filter(Boolean).map(String) : [];
    if (!list.length) {
      const error = new Error('Select at least one feedback entry.');
      error.status = 400;
      throw error;
    }
    if (!this.bulkActions.includes(action)) {
      const error = new Error('Unknown bulk action.');
      error.status = 400;
      throw error;
    }

    if (action === 'delete') {
      /**
       * Xoá hàng loạt đi qua engine TỪNG PHIẾU.
       *
       * Chậm hơn một câu UPDATE và cố ý: mỗi phiếu phải được adapter thẩm định
       * riêng và để lại sự kiện riêng, nếu không nhật ký chỉ có một dòng "đã
       * xoá N phiếu" mà không nói được phiếu nào. Một phiếu bị chặn không làm
       * hỏng cả lô.
       */
      const batchId = lifecycleEngine.newBatchId();
      const blocked = [];
      let affected = 0;
      for (const id of list) {
        try {
          await this.softDelete(id, access, { batchId });
          affected += 1;
        } catch (error) {
          blocked.push({ id, reason: error.message });
        }
      }
      return { action, affected, blocked, batchId };
    }

    // Đọc trạng thái CŨ trước khi ghi đè: timeline cần biết phiếu đi từ đâu tới
    // đâu, mà updateMany() thì không trả lại được điều đó.
    const before = await Promise.all(list.map(id => feedbackRepository.findById(id)));

    const status = action === 'spam' ? Feedback.STATUS.SPAM : Feedback.STATUS.ARCHIVED;
    const affected = await feedbackRepository.updateMany(list, { status });

    /**
     * Thao tác hàng loạt để lại lịch sử ĐẦY ĐỦ như thao tác lẻ - nếu không,
     * timeline sẽ có một khoảng trống không giải thích được mỗi lần admin dùng
     * Bulk Actions.
     *
     * Chỉ ghi/báo cho những dòng THẬT SỰ đổi trạng thái: chọn lại một góp ý đã
     * archived rồi bấm Archive lần nữa không được sinh thêm tin nào.
     */
    for (const row of before) {
      if (!row || row.status === status) continue;

      await supportEventService.recordStatusChanged(
        TICKET_TYPE, row.id, access.userId, row.status, status
      );

      // 'spam' im lặng, đúng như đường đổi trạng thái lẻ.
      if (status === Feedback.STATUS.SPAM) continue;

      const fresh = await feedbackRepository.findById(row.id);
      await this.notifyOwner(fresh, 'archived', {
        statusLabel: this.statusLabel(status),
        fromLabel: this.statusLabel(row.status)
      });
    }

    return { action, affected };
  }

  // ==================================================================
  // 12. LỊCH SỬ PHIẾU (Sprint 7, Phần 4)
  // ==================================================================

  /**
   * Timeline + lịch sử trả lời + lịch sử thông báo của MỘT góp ý.
   *
   * `includeInternal` chỉ bật cho admin, và quyền đó được kiểm ở ĐÂY chứ không
   * tin vào tham số từ nơi gọi. Người gửi chỉ đọc được lịch sử góp ý của CHÍNH
   * MÌNH - kiểm bằng findOwnedById, không phải bằng cách lọc sau khi đã đọc.
   */
  async getHistory(id, access) {
    const isAdmin = this.isAdmin(access);

    if (!isAdmin) {
      this.assertSignedIn(access);
      const owned = await feedbackRepository.findOwnedById(id, access.userId);
      if (!owned) {
        const error = new Error('Feedback not found.');
        error.status = 404;
        throw error;
      }
    } else {
      const row = await feedbackRepository.findById(id);
      if (!row) {
        const error = new Error('Feedback not found.');
        error.status = 404;
        throw error;
      }
    }

    return supportEventService.history(TICKET_TYPE, id, { includeInternal: isAdmin });
  }

  /**
   * Tra cứu theo MÃ PHIẾU.
   *
   * Người gửi tra được góp ý của chính mình; admin tra được mọi góp ý. Kiểm
   * quyền sau khi tìm thấy chứ không lộ ra rằng mã đó có tồn tại hay không: cả
   * hai trường hợp đều trả về đúng một thông điệp 404.
   */
  async lookupByTicket(ticketNumber, access) {
    const code = this.normalizeText(ticketNumber, 30);
    const notFound = () => {
      const error = new Error('No feedback matches that ticket number.');
      error.status = 404;
      return error;
    };
    if (!code) throw notFound();

    const row = await feedbackRepository.findByTicket(code);
    if (!row) throw notFound();

    const windowHours = await this.getWithdrawWindowHours();

    if (this.isAdmin(access)) {
      const full = await feedbackRepository.findById(row.id);
      return {
        ticket: this.presentForAdmin(full, windowHours),
        ...(await supportEventService.history(TICKET_TYPE, row.id, { includeInternal: true }))
      };
    }

    this.assertSignedIn(access);
    if (row.user_id !== access.userId) throw notFound();

    return {
      ticket: this.presentForOwner(row, windowHours),
      ...(await supportEventService.history(TICKET_TYPE, row.id, { includeInternal: false }))
    };
  }

  // ==================================================================
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.4)
  // ==================================================================

  /**
   * Dịch quyền SẴN CÓ sang kết quả engine đọc được.
   *
   * KHÔNG thiết kế lại phân quyền: vẫn đúng điều kiện của assertIsAdmin và giữ
   * NGUYÊN câu chữ. Khác duy nhất là trả về quyết định thay vì ném lỗi, để một
   * lần thử trái phép cũng để lại sự kiện permission_denied trong nhật ký.
   */
  // eslint-disable-next-line class-methods-use-this
  lifecyclePermission(access) {
    const admin = !!(access && access.isAdmin);
    return new LifecyclePermission({
      actorId: (access && access.userId) || null,
      actorRole: admin
        ? LifecycleEvent.ACTOR_ROLES.ADMIN
        : (access && access.isAuthenticated ? LifecycleEvent.ACTOR_ROLES.OWNER : null),
      allowed: admin,
      reason: admin ? null : 'Only administrators can manage feedback.'
    });
  }

  lifecycleContext(access, extra = {}) {
    return new LifecycleContext({
      permission: this.lifecyclePermission(access),
      adapter: feedbackLifecycleAdapter,
      strategy: feedbackLifecycleAdapter.strategy,
      source: LifecycleEvent.SOURCES.ADMIN,
      ...extra
    });
  }

  /**
   * Xoá = CHUYỂN VÀO THÙNG RÁC (active -> delete_approved -> trash).
   *
   * Phiếu KHÔNG bao giờ bị xoá vĩnh viễn - adapter chặn cứng bước đó. Mã phiếu
   * và toàn bộ support_events của nó ở lại nguyên vẹn.
   */
  async softDelete(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);

    await lifecycleEngine.transition({
      entityType: 'feedback',
      entityId: id,
      event: LC_EVENTS.DELETE_APPROVED,
      toLifecycleState: LC_STATES.DELETE_APPROVED
    }, context);

    await lifecycleEngine.transition({
      entityType: 'feedback',
      entityId: id,
      event: LC_EVENTS.MOVED_TO_TRASH,
      toLifecycleState: LC_STATES.TRASH
    }, context);

    return { id, deleted: true };
  }

  /** Khôi phục từ Thùng rác. Lịch sử phiếu chưa từng bị đụng nên tự đủ. */
  async restore(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);
    await lifecycleEngine.transition({
      entityType: 'feedback',
      entityId: id,
      event: LC_EVENTS.RESTORED,
      toLifecycleState: LC_STATES.ACTIVE
    }, context);
    return { id, restored: true };
  }

  /** Những phiếu đang nằm trong Thùng rác. */
  async findTrash(access) {
    this.assertIsAdmin(access);
    const rows = await feedbackRepository.findByLifecycleState(LC_STATES.TRASH);
    return rows.map(row => ({
      id: row.id,
      ticketNumber: row.ticket_number,
      status: row.status,
      deletedAt: row.deleted_at
    }));
  }

  /** Nhật ký vòng đời của MỘT phiếu (khác timeline nghiệp vụ ở support_events). */
  async getLifecycleTimeline(id, access) {
    this.assertIsAdmin(access);
    const events = await lifecycleEngine.getTimeline('feedback', id);
    return events.map(e => ({
      event: e.event_type,
      label: LifecycleEvent.LABELS[e.event_type] || e.event_type,
      category: e.event_category,
      from: e.lifecycle_state_before,
      to: e.lifecycle_state_after,
      reason: e.reason,
      actorId: e.actor_id,
      at: e.created_at
    }));
  }

  // ==================================================================
  // 11. THỐNG KÊ
  // ==================================================================

  /**
   * Số liệu cho các thẻ thống kê sẵn có - KHÔNG kèm thư viện biểu đồ nào.
   *
   * Đếm trên đúng tập dòng mà bộ lọc hiện hành đang chọn (repository dùng chung
   * buildWhere), nên con số trên thẻ luôn khớp với bảng bên dưới.
   */
  async getSummary(filters, access) {
    this.assertIsAdmin(access);

    const scope = this.adminScope();
    const now = Date.now();
    const weekAgo = new Date(now - 7 * DAY_MS);
    const monthAgo = new Date(now - 30 * DAY_MS);

    const [summary, weekly, monthly] = await Promise.all([
      feedbackRepository.summarize(filters, scope),
      feedbackRepository.countSince(weekAgo, filters, scope),
      feedbackRepository.countSince(monthAgo, filters, scope)
    ]);

    const byStatus = {};
    Object.values(Feedback.STATUS).forEach(s => { byStatus[s] = 0; });
    summary.byStatus.forEach(r => { byStatus[r.status] = Number(r.total) || 0; });

    const byCategory = {};
    Feedback.CATEGORY_VALUES.forEach(c => { byCategory[c] = 0; });
    summary.byCategory.forEach(r => { byCategory[r.category] = Number(r.total) || 0; });

    const total = Number(summary.totals ? summary.totals.total : 0) || 0;
    const rawAverage = summary.totals ? Number(summary.totals.average_rating) : 0;

    return {
      total,
      // Làm tròn một chữ số ở SERVER để mọi nơi hiển thị cùng một con số.
      averageRating: total ? Math.round(rawAverage * 10) / 10 : 0,
      weekly,
      monthly,
      byStatus,
      statusDistribution: Object.values(Feedback.STATUS).map(value => ({
        value, label: this.statusLabel(value), total: byStatus[value]
      })),
      byCategory,
      categoryDistribution: Feedback.CATEGORIES.map(c => ({
        value: c.value, label: c.label, total: byCategory[c.value]
      }))
    };
  }
}

module.exports = new FeedbackService();
