'use strict';

const crypto = require('crypto');
const faqQuestionRepository = require('../repositories/faqQuestion.repository');
// Epic 1, Sprint B Phần 3.4: xoá / khôi phục đi qua nền tảng vòng đời dùng chung.
const lifecycleEngine = require('./lifecycleEngine.service');
const faqQuestionLifecycleAdapter = require('./faqQuestionLifecycle.adapter');
const { LifecycleContext, LifecyclePermission } = require('./lifecycleContext');
const { LifecycleEvent } = require('../models');

const LC_STATES = LifecycleEvent.LIFECYCLE_STATES;
const LC_EVENTS = LifecycleEvent.EVENTS;
const faqService = require('./faq.service');
const recipeService = require('./recipe.service');
const antiSpamService = require('./antiSpam.service');
const supportEventService = require('./supportEvent.service');
const settingService = require('./setting.service');
const { FaqQuestion, FAQ } = require('../models');

/**
 * ==================================================================
 * QUESTION QUEUE (Sprint 8, Phần 2)
 * ==================================================================
 *
 * Luồng đúng theo đề bài, không nhánh nào bỏ qua bước nào:
 *   Question -> Duplicate Detection -> Counter -> Top Asked -> Need Review
 *            -> Admin Decision -> Published FAQ
 *
 * KHÔNG BAO GIỜ TỰ XUẤT BẢN. Khi một nhóm chạm ngưỡng, hệ thống chỉ dựng một FAQ
 * NHÁP với câu trả lời tạm; việc đăng lên vẫn phải do admin bấm. Đề bài ghi rõ
 * "No automatic publishing".
 *
 * CÙNG MODULE với faq.service - đây là hàng chờ đầu vào của chính nó, và bước
 * chuyển đổi gọi thẳng faqService.createFromQuestion thay vì tự dựng lấy một mục
 * FAQ (nếu tự dựng thì sẽ có hai nơi biết cách tạo FAQ).
 *
 * DÙNG LẠI, KHÔNG DỰNG MỚI
 *   - Chống spam : antiSpam.service (chung với Feedback / Contact).
 *   - Thông báo  : supportEvent.service - đúng một tầng được phép gửi tin.
 *   - Quyền      : recipeService.resolveViewerAccess.
 *   - Rút lại    : cùng cửa sổ 24 giờ với Feedback / Contact.
 */

// Gia tri mac dinh du phong - nguon that su la settingService.getFaqSettings()
// (Sprint 9 Part 4). Hạn mức riêng của module. Rộng hơn Contact (3/5) vì đặt
// câu hỏi là hành vi bình thường của người đang tìm hiểu, và câu hỏi trùng sẽ
// được gộp chứ không tạo thêm việc cho đội hỗ trợ.
const DEFAULT_GUEST_MAX_PER_DAY = 5;
const DEFAULT_MEMBER_MAX_PER_DAY = 10;

const TICKET_TYPE = supportEventService.TICKET_TYPES.FAQ_QUESTION;
const LABEL = 'question';

/**
 * Từ dừng bị loại khỏi chữ ký so trùng.
 *
 * Giữ danh sách NGẮN và chỉ gồm từ chức năng: cắt quá tay sẽ khiến hai câu hỏi
 * khác hẳn nhau rút gọn về cùng một chữ ký, và hệ thống sẽ gộp nhầm chúng thành
 * một - hỏng còn nặng hơn là không gộp được.
 */
const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does', 'for',
  'from', 'how', 'i', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'that',
  'the', 'this', 'to', 'was', 'what', 'when', 'where', 'which', 'why', 'will',
  'with', 'you', 'your'
]);

class FaqQuestionService {
  // ==================================================================
  // 0. QUYỀN
  // ==================================================================

  async resolveViewerAccess(dbUser) {
    return recipeService.resolveViewerAccess(dbUser);
  }

  isAdmin(access) {
    return !!access && access.isAdmin === true;
  }

  assertIsAdmin(access) {
    if (!this.isAdmin(access)) {
      const error = new Error('Only administrators can manage the question queue.');
      error.status = 403;
      throw error;
    }
  }

  assertSignedIn(access) {
    if (!access || !access.userId) {
      const error = new Error('Please sign in to view your questions.');
      error.status = 401;
      throw error;
    }
  }

  // ==================================================================
  // 1. DANH SÁCH LỰA CHỌN
  // ==================================================================

  get statusOptions() { return FaqQuestion.STATUS_VALUES; }
  get statusLabels() { return FaqQuestion.STATUS_LABELS; }
  get categories() { return FAQ.CATEGORIES; }
  get withdrawWindowHours() { return FaqQuestion.WITHDRAW_WINDOW_HOURS; }

  async getWithdrawWindowHours() {
    return (await settingService.getSupportSettings()).withdrawWindowHours;
  }

  get sortOptions() {
    return ['newest', 'oldest', 'most_asked', 'updated'];
  }

  get bulkActions() {
    return ['resolve', 'archive', 'delete'];
  }

  statusLabel(value) {
    return FaqQuestion.STATUS_LABELS[value] || value;
  }

  normalizeText(value, max) {
    if (value === undefined || value === null) return null;
    const text = String(value).trim();
    if (!text) return null;
    return text.length > max ? text.slice(0, max) : text;
  }

  // ==================================================================
  // 2. CẤU HÌNH
  // ==================================================================

  /**
   * Đọc cấu hình Question Queue.
   *
   * Sprint 9 Part 4: THAY THẾ bảng `faq_settings` (singleton row) bằng ba
   * Setting của Control Center (`faq.duplicate_threshold`,
   * `faq.auto_draft_enabled`, `faq.auto_draft_answer`) - settingService đã tự
   * cache và tự có giá trị mặc định an toàn nếu chưa từng bị admin sửa, nên
   * không cần findOrCreate như bảng riêng trước đây.
   */
  async getSettings() {
    const faqSettings = await settingService.getFaqSettings();
    return {
      duplicate_threshold: faqSettings.duplicateThreshold,
      auto_draft_enabled: faqSettings.autoDraftEnabled,
      auto_draft_answer: faqSettings.autoDraftAnswer
    };
  }

  async getSettingsForAdmin(access) {
    this.assertIsAdmin(access);
    const row = await this.getSettings();
    return {
      duplicateThreshold: row.duplicate_threshold,
      autoDraftEnabled: !!row.auto_draft_enabled,
      autoDraftAnswer: row.auto_draft_answer
    };
  }

  /**
   * Cập nhật cấu hình - ghi thẳng qua settingService.updateValue() (Control
   * Center), có lịch sử thay đổi giống mọi Setting khác thay vì một bảng riêng.
   *
   * Ngưỡng bị CHẶN DƯỚI ở 2: đặt 1 sẽ biến mọi câu hỏi vừa gửi thành FAQ nháp
   * ngay lập tức, tức là bỏ hẳn bước "Need Review" mà đề bài yêu cầu.
   */
  async updateSettings(data, access) {
    this.assertIsAdmin(access);

    if (data.duplicateThreshold !== undefined) {
      const value = parseInt(data.duplicateThreshold, 10);
      if (Number.isNaN(value) || value < 2 || value > 1000) {
        const error = new Error('The duplicate threshold must be between 2 and 1000.');
        error.status = 400;
        throw error;
      }
      await settingService.updateValue('faq.duplicate_threshold', String(value), {
        userId: access.userId, reason: 'FAQ question queue settings updated'
      });
    }

    if (data.autoDraftEnabled !== undefined) {
      const enabled = data.autoDraftEnabled === true
        || data.autoDraftEnabled === 'true' || data.autoDraftEnabled === 1;
      await settingService.updateValue('faq.auto_draft_enabled', String(enabled), {
        userId: access.userId, reason: 'FAQ question queue settings updated'
      });
    }

    if (data.autoDraftAnswer !== undefined) {
      const text = this.normalizeText(data.autoDraftAnswer, 5000);
      if (!text) {
        const error = new Error('The automatic draft answer cannot be empty.');
        error.status = 400;
        throw error;
      }
      await settingService.updateValue('faq.auto_draft_answer', text, {
        userId: access.userId, reason: 'FAQ question queue settings updated'
      });
    }

    return this.getSettingsForAdmin(access);
  }

  // ==================================================================
  // 3. PHÁT HIỆN TRÙNG
  // ==================================================================

  /**
   * Chữ ký chuẩn hoá của một câu hỏi.
   *
   * Cách làm: hạ chữ thường -> bỏ mọi thứ không phải chữ/số -> bỏ từ dừng -> bỏ
   * từ trùng -> SẮP THEO THỨ TỰ CHỮ CÁI -> nối lại.
   *
   * Sắp xếp là mấu chốt: "how do I cancel my membership" và "membership cancel
   * how" cùng ra một chữ ký, nên hai cách hỏi khác nhau của cùng một việc vẫn
   * gộp được. Không sắp thì chỉ khớp khi trùng đúng từng chữ, và tính năng gộp
   * gần như vô dụng.
   *
   * Cắt ở 191 ký tự để vừa một cột có chỉ mục dưới utf8mb4 (giới hạn 767 byte
   * của InnoDB với index prefix cũ).
   */
  fingerprintOf(title, question) {
    const raw = `${title || ''} ${question || ''}`.toLowerCase();

    const tokens = raw
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .filter(word => !STOP_WORDS.has(word))
      // Bỏ từ một ký tự: chúng gần như không mang nghĩa nhưng lại dễ làm lệch
      // chữ ký giữa hai câu hỏi vốn giống nhau.
      .filter(word => word.length > 1);

    const unique = Array.from(new Set(tokens)).sort();
    if (!unique.length) return null;

    return unique.join(' ').slice(0, 191);
  }

  // ==================================================================
  // 4. MÃ PHIẾU
  // ==================================================================

  /**
   * QN-YYYYMMDD-NNNNNN. Tiền tố riêng, độc lập hoàn toàn với FB- và CT-.
   *
   * Cùng cơ chế với Feedback / Contact: số thứ tự suy từ mã LỚN NHẤT đã cấp
   * trong ngày, cột có ràng buộc UNIQUE, và hàm gửi thử lại khi va chạm.
   */
  ticketPrefix(now = new Date()) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `QN-${y}${m}${d}-`;
  }

  buildTicketNumber(sequence, now = new Date()) {
    return `${this.ticketPrefix(now)}${String(sequence).padStart(6, '0')}`;
  }

  async nextTicketNumber(now = new Date()) {
    const prefix = this.ticketPrefix(now);
    const last = await faqQuestionRepository.findLastTicketForPrefix(prefix);
    const lastSequence = last ? parseInt(String(last).slice(prefix.length), 10) : 0;
    return this.buildTicketNumber((Number.isNaN(lastSequence) ? 0 : lastSequence) + 1, now);
  }

  // ==================================================================
  // 5. GỬI CÂU HỎI
  // ==================================================================

  async issueCaptcha() {
    return antiSpamService.issueCaptcha();
  }

  /**
   * Nhận một câu hỏi mới.
   *
   * Thành viên KHÔNG được hỏi lại thông tin liên hệ: mọi giá trị guest_* bị bỏ
   * qua hoàn toàn nếu người gửi đã đăng nhập. Nếu chỉ "ưu tiên tài khoản" thì một
   * request tự chế vẫn gắn được email lạ vào câu hỏi của người khác.
   *
   * Trả về cả `isDuplicate` để giao diện nói đúng sự thật: câu hỏi đã được gộp
   * vào một nhóm sẵn có chứ không tạo ra một phiếu mới.
   */
  async submit(data, access, context = {}) {
    const isGuest = !access || !access.userId;

    const faqSettings = await settingService.getFaqSettings();
    await antiSpamService.assertNotSpam({
      access,
      ipAddress: context.ipAddress,
      honeypot: data.website,
      captchaToken: data.captchaToken,
      captchaAnswer: data.captchaAnswer,
      guestMaxPerDay: faqSettings.questionGuestMaxPerDay ?? DEFAULT_GUEST_MAX_PER_DAY,
      memberMaxPerDay: faqSettings.questionMemberMaxPerDay ?? DEFAULT_MEMBER_MAX_PER_DAY,
      countByIpSince: (ip, since) => faqQuestionRepository.countByIpSince(ip, since),
      countByUserSince: (userId, since) => faqQuestionRepository.countByUserSince(userId, since),
      noun: 'questions'
    });

    const title = this.normalizeText(data.title, 255);
    if (!title || title.length < 5) {
      const error = new Error('Please enter a question title of at least 5 characters.');
      error.status = 400;
      throw error;
    }

    const question = this.normalizeText(data.question, 5000);
    if (!question || question.length < 10) {
      const error = new Error('Please describe your question in at least 10 characters.');
      error.status = 400;
      throw error;
    }

    const category = FAQ.CATEGORY_VALUES.includes(data.category) ? data.category : 'general';

    let guestName = null;
    let guestEmail = null;
    if (isGuest) {
      guestName = this.normalizeText(data.guestName, 150);
      guestEmail = this.normalizeText(data.guestEmail, 255);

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

    const fingerprint = this.fingerprintOf(title, question);

    // --- Gộp trùng ---------------------------------------------------
    // Tìm nhóm sẵn có TRƯỚC khi ghi, để dòng mới được gắn thẳng vào nhóm đúng.
    const primary = await faqQuestionRepository.findPrimaryByFingerprint(fingerprint);

    const created = await this.insertQuestion({
      title,
      question,
      category,
      fingerprint,
      userId: isGuest ? null : access.userId,
      guestName,
      guestEmail,
      context,
      duplicateOf: primary ? primary.id : null
    });

    let counter = primary;
    if (primary) {
      // Bộ đếm nằm trên dòng ĐẠI DIỆN và tăng nguyên tử.
      counter = await faqQuestionRepository.incrementTimesAsked(primary.id, 1);
    }

    await supportEventService.recordSubmitted(TICKET_TYPE, created.id, created.user_id);
    await this.notifyOwner(created, 'submitted');

    // --- Ngưỡng -> FAQ nháp -------------------------------------------
    // Chạy SAU khi đã ghi và đã báo nhận: người gửi không phải chờ bước này, và
    // nếu nó hỏng thì câu hỏi của họ vẫn nằm an toàn trong hàng chờ.
    let autoDraft = null;
    if (counter) autoDraft = await this.maybeCreateAutoDraft(counter);

    return {
      ...this.presentForOwner(created, await this.getWithdrawWindowHours()),
      isDuplicate: !!primary,
      timesAsked: counter ? counter.times_asked : 1,
      autoDraftCreated: !!autoDraft
    };
  }

  /**
   * Chèn dòng câu hỏi, thử lại khi mã phiếu va chạm.
   *
   * Mã có ràng buộc UNIQUE; hai người gửi cùng giây có thể đụng nhau, nên thử lại
   * vài lượt thay vì để người dùng nhận lỗi 500. Lần thử lại chắc chắn ra số mới
   * vì dòng vừa chèn đã nâng giá trị lớn nhất lên.
   */
  async insertQuestion({ title, question, category, fingerprint, userId, guestName, guestEmail, context, duplicateOf }) {
    const payload = {
      title,
      question,
      category,
      fingerprint,
      user_id: userId,
      guest_name: guestName,
      guest_email: guestEmail,
      duplicate_of: duplicateOf,
      // Bản trùng luôn giữ times_asked = 1; chỉ dòng đại diện mới đếm cả nhóm.
      times_asked: 1,
      status: FaqQuestion.STATUS.PENDING,
      ip_address: this.normalizeText(context.ipAddress, 45),
      user_agent: this.normalizeText(context.userAgent, 500)
    };

    let created = null;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      const now = new Date();
      const ticket = await this.nextTicketNumber(now);
      try {
        created = await faqQuestionRepository.create({
          id: `qst-${crypto.randomUUID()}`,
          ticket_number: ticket,
          ...payload
        });
      } catch (error) {
        const isDuplicate = error && (error.name === 'SequelizeUniqueConstraintError'
          || /Duplicate entry/i.test(error.message || ''));
        if (!isDuplicate || attempt === 4) throw error;
      }
    }

    return created;
  }

  // ==================================================================
  // 6. AUTO FAQ
  // ==================================================================

  /**
   * Dựng FAQ NHÁP khi một nhóm chạm ngưỡng.
   *
   * BỐN điều kiện, tất cả đều cần thiết:
   *   1. tính năng đang bật;
   *   2. đã đạt ngưỡng;
   *   3. nhóm này CHƯA từng sinh FAQ (converted_faq_id rỗng) - nếu không, mỗi
   *      câu hỏi mới sau ngưỡng sẽ đẻ thêm một bản nháp nữa;
   *   4. nhóm chưa bị đóng (resolved/archived) - admin đã xử lý rồi thì thôi.
   *
   * Luôn tạo ở trạng thái NHÁP. Đề bài: "No automatic publishing."
   *
   * Hỏng ở đây KHÔNG được làm hỏng việc đã nhận câu hỏi, nên toàn bộ nằm trong
   * try/catch và chỉ ghi log.
   */
  async maybeCreateAutoDraft(primary) {
    try {
      const settings = await this.getSettings();
      if (!settings.auto_draft_enabled) return null;
      if (Number(primary.times_asked) < Number(settings.duplicate_threshold)) return null;
      if (primary.converted_faq_id) return null;
      if ([FaqQuestion.STATUS.RESOLVED, FaqQuestion.STATUS.ARCHIVED, FaqQuestion.STATUS.CONVERTED]
        .includes(primary.status)) return null;

      const faq = await faqService.createFromQuestion(primary, {
        answer: settings.auto_draft_answer,
        auto: true
      });

      // Nhóm chuyển sang 'reviewing' chứ KHÔNG phải 'converted': bản nháp mới chỉ
      // được dựng, chưa ai duyệt. 'converted' chỉ đúng khi admin đã đăng nó.
      await faqQuestionRepository.update(primary.id, {
        converted_faq_id: faq.id,
        status: FaqQuestion.STATUS.REVIEWING
      });

      return faq;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[faq-question] auto draft failed:', error.message);
      return null;
    }
  }

  // ==================================================================
  // 7. THÔNG BÁO
  // ==================================================================

  /**
   * Bọc mỏng quanh supportEventService.notify - đúng MỘT tầng được phép gửi tin
   * trong cả dự án, nên một sự kiện không thể sinh ra hai thông báo.
   */
  async notifyOwner(row, kind, extra = {}) {
    if (!row) return null;

    const messages = supportEventService.messages(LABEL, row.ticket_number, {
      subject: row.title,
      ...extra
    });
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
  // 8. TRÌNH BÀY
  // ==================================================================

  plain(row) {
    if (!row) return null;
    return typeof row.toJSON === 'function' ? row.toJSON() : row;
  }

  withdrawDeadline(createdAt, windowHours = FaqQuestion.WITHDRAW_WINDOW_HOURS) {
    return new Date(
      new Date(createdAt).getTime() + windowHours * 60 * 60 * 1000
    );
  }

  canWithdraw(row, windowHours = FaqQuestion.WITHDRAW_WINDOW_HOURS) {
    if (!row || row.withdrawn_at) return false;
    // Đã thành FAQ thì không rút lại được nữa - nội dung đã bước sang một vòng
    // đời khác và có thể đang hiển thị công khai.
    if (row.status === FaqQuestion.STATUS.CONVERTED) return false;
    return Date.now() < this.withdrawDeadline(row.created_at, windowHours).getTime();
  }

  /**
   * Dữ liệu NGƯỜI GỬI được nhìn thấy.
   *
   * Liệt kê từng trường được phép ra ngoài - ghi chú nội bộ, IP, user-agent và
   * chữ ký so trùng KHÔNG bao giờ có mặt ở đây.
   */
  presentForOwner(row, windowHours = FaqQuestion.WITHDRAW_WINDOW_HOURS) {
    const plain = this.plain(row);
    if (!plain) return null;

    const converted = plain.convertedFaq || null;

    return {
      id: plain.id,
      ticketNumber: plain.ticket_number,
      title: plain.title,
      question: plain.question,
      category: plain.category,
      categoryLabel: faqService.categoryLabel(plain.category),
      status: plain.status,
      statusLabel: this.statusLabel(plain.status),
      createdAt: plain.created_at,
      timesAsked: Number(plain.times_asked) || 1,

      // "Converted to FAQ (if applicable)" - chỉ dẫn tới mục FAQ khi nó đã THẬT
      // SỰ được xuất bản; một bản nháp chưa duyệt không nên lộ ra ngoài.
      convertedFaqId: converted && converted.status === FAQ.PUBLIC_STATUS ? converted.id : null,
      convertedFaqTitle: converted && converted.status === FAQ.PUBLIC_STATUS ? converted.title : null,

      isWithdrawn: !!plain.withdrawn_at,
      canWithdraw: this.canWithdraw(plain, windowHours),
      withdrawDeadline: this.withdrawDeadline(plain.created_at, windowHours)
    };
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
        email: user.email,
        role: user.role
      };
    }
    return {
      type: 'guest',
      userId: null,
      name: row.guest_name || 'Guest',
      email: row.guest_email || null,
      role: 'guest'
    };
  }

  /** Dữ liệu khu QUẢN TRỊ - gồm cả thông tin nội bộ. */
  presentForAdmin(row, windowHours = FaqQuestion.WITHDRAW_WINDOW_HOURS) {
    const plain = this.plain(row);
    if (!plain) return null;

    const converted = plain.convertedFaq || null;

    return {
      ...this.presentForOwner(plain, windowHours),
      sender: this.senderOf(plain),
      isGuest: !plain.user_id,
      isDuplicate: !!plain.duplicate_of,
      duplicateOf: plain.duplicate_of || null,
      adminNote: plain.admin_note || null,
      reviewedBy: plain.reviewer ? plain.reviewer.username : null,
      allowedNextStatuses: FaqQuestion.STATUS_FLOW[plain.status] || [],
      // Bản nháp gắn với nhóm này, kể cả khi chưa xuất bản - admin cần thấy nó.
      draftFaqId: converted ? converted.id : null,
      draftFaqStatus: converted ? converted.status : null,
      technical: {
        ipAddress: plain.ip_address || null,
        userAgent: plain.user_agent || null
      }
    };
  }

  // ==================================================================
  // 9. TRANG PROFILE
  // ==================================================================

  async findAllForOwner(filters, access) {
    this.assertSignedIn(access);

    const [faqSettings, windowHours] = await Promise.all([
      settingService.getFaqSettings(),
      this.getWithdrawWindowHours()
    ]);

    // Phạm vi ép ở server: chỉ dòng của chính người này. Không tham số URL nào
    // đổi được điều đó.
    const result = await faqQuestionRepository.findAll(
      { ...filters, limit: filters.limit || faqSettings.questionDefaultPageSize },
      { userId: access.userId }
    );

    return {
      count: result.count,
      rows: result.rows.map(row => this.presentForOwner(row, windowHours))
    };
  }

  /**
   * Người gửi tự rút lại trong 24 giờ - CÙNG quy tắc với Feedback và Contact.
   *
   * Rút một câu ĐẠI DIỆN không xoá nhóm: các bản trùng vẫn còn và bộ đếm giữ
   * nguyên, vì chúng là câu hỏi của những người khác.
   */
  async withdraw(id, access) {
    this.assertSignedIn(access);

    const row = await faqQuestionRepository.findOwnedById(id, access.userId);
    if (!row) {
      const error = new Error('Question not found.');
      error.status = 404;
      throw error;
    }
    if (row.withdrawn_at) {
      const error = new Error('This question has already been withdrawn.');
      error.status = 409;
      throw error;
    }
    if (row.status === FaqQuestion.STATUS.CONVERTED) {
      const error = new Error('This question has been published as a FAQ and can no longer be withdrawn.');
      error.status = 409;
      throw error;
    }
    const windowHours = await this.getWithdrawWindowHours();
    if (!this.canWithdraw(row, windowHours)) {
      const error = new Error(
        `Questions can only be withdrawn within ${windowHours} hours of submission.`
      );
      error.status = 403;
      throw error;
    }

    const updated = await faqQuestionRepository.update(id, { withdrawn_at: new Date() });
    await supportEventService.recordWithdrawn(TICKET_TYPE, id, access.userId);
    return this.presentForOwner(updated, windowHours);
  }

  // ==================================================================
  // 10. KHU QUẢN TRỊ
  // ==================================================================

  adminScope() {
    // Hàng chờ chỉ hiển thị câu ĐẠI DIỆN, và bỏ qua câu đã bị rút.
    return { primaryOnly: true, excludeWithdrawn: true };
  }

  async findAllForAdmin(filters, access) {
    this.assertIsAdmin(access);
    const [faqSettings, windowHours] = await Promise.all([
      settingService.getFaqSettings(),
      this.getWithdrawWindowHours()
    ]);
    const result = await faqQuestionRepository.findAll(
      { ...filters, limit: filters.limit || faqSettings.questionDefaultPageSize },
      this.adminScope()
    );
    return {
      count: result.count,
      rows: result.rows.map(row => this.presentForAdmin(row, windowHours))
    };
  }

  async getByIdForAdmin(id, access) {
    this.assertIsAdmin(access);
    const row = await faqQuestionRepository.findById(id);
    if (!row) {
      const error = new Error('Question not found.');
      error.status = 404;
      throw error;
    }

    // Kèm các bản trùng để admin thấy chính xác ai đã hỏi cùng một việc.
    const duplicates = await faqQuestionRepository.findDuplicatesOf(id);

    return {
      ...this.presentForAdmin(row, await this.getWithdrawWindowHours()),
      duplicates: duplicates.map(d => ({
        id: d.id,
        ticketNumber: d.ticket_number,
        title: d.title,
        createdAt: d.created_at,
        sender: this.senderOf(this.plain(d))
      }))
    };
  }

  /** Top Asked - nguồn của bảng xếp hạng ở trang quản trị. */
  async getTopAsked(access, { limit = 10 } = {}) {
    this.assertIsAdmin(access);
    const [rows, windowHours] = await Promise.all([
      faqQuestionRepository.findTopAsked({ limit, minTimes: 2 }),
      this.getWithdrawWindowHours()
    ]);
    return rows.map(r => this.presentForAdmin(r, windowHours));
  }

  /** Những nhóm đã chạm ngưỡng mà chưa xử lý - danh sách "Need Review". */
  async getNeedingReview(access) {
    this.assertIsAdmin(access);
    const [settings, windowHours] = await Promise.all([
      this.getSettings(),
      this.getWithdrawWindowHours()
    ]);
    const rows = await faqQuestionRepository.findNeedingReview(settings.duplicate_threshold);
    return rows.map(r => this.presentForAdmin(r, windowHours));
  }

  async changeStatus(id, status, access) {
    this.assertIsAdmin(access);

    const row = await faqQuestionRepository.findById(id);
    if (!row) {
      const error = new Error('Question not found.');
      error.status = 404;
      throw error;
    }
    if (!FaqQuestion.STATUS_VALUES.includes(status)) {
      const error = new Error('Unknown question status.');
      error.status = 400;
      throw error;
    }
    const windowHours = await this.getWithdrawWindowHours();
    if (row.status === status) return this.presentForAdmin(row, windowHours);

    const allowed = FaqQuestion.STATUS_FLOW[row.status] || [];
    if (!allowed.includes(status)) {
      const error = new Error(
        `A question cannot move from ${this.statusLabel(row.status)} to ${this.statusLabel(status)}.`
      );
      error.status = 409;
      throw error;
    }

    const updated = await faqQuestionRepository.update(id, {
      status,
      reviewed_by: access.userId
    });
    await supportEventService.recordStatusChanged(TICKET_TYPE, id, access.userId, row.status, status);
    return this.presentForAdmin(updated, windowHours);
  }

  async saveNote(id, note, access) {
    this.assertIsAdmin(access);
    const row = await faqQuestionRepository.findById(id);
    if (!row) {
      const error = new Error('Question not found.');
      error.status = 404;
      throw error;
    }
    const text = this.normalizeText(note, 20000);
    const updated = await faqQuestionRepository.update(id, {
      admin_note: text,
      reviewed_by: access.userId
    });
    if (text) await supportEventService.recordNote(TICKET_TYPE, id, access.userId, text);
    return this.presentForAdmin(updated, await this.getWithdrawWindowHours());
  }

  /**
   * Gộp thủ công: gắn `sourceId` làm bản trùng của `targetId`.
   *
   * Bộ đếm của đích được cộng thêm ĐÚNG số lần của nguồn, nên không mất lượt nào
   * khi admin gộp hai nhóm đã cùng tích luỹ.
   *
   * Ba lối chặn, mỗi lối đều đã có thể xảy ra trong thực tế:
   *   - gộp vào chính nó;
   *   - gộp vào một dòng vốn đã là bản trùng (sẽ tạo chuỗi lồng nhau);
   *   - gộp một dòng đang có bản trùng của riêng nó (sẽ bỏ rơi cả nhóm con).
   */
  async merge(sourceId, targetId, access) {
    this.assertIsAdmin(access);

    if (!sourceId || !targetId || sourceId === targetId) {
      const error = new Error('Choose two different questions to merge.');
      error.status = 400;
      throw error;
    }

    const [source, target] = await Promise.all([
      faqQuestionRepository.findById(sourceId),
      faqQuestionRepository.findById(targetId)
    ]);

    if (!source || !target) {
      const error = new Error('Question not found.');
      error.status = 404;
      throw error;
    }
    if (target.duplicate_of) {
      const error = new Error('Merge into the primary question of that group instead.');
      error.status = 409;
      throw error;
    }

    const children = await faqQuestionRepository.findDuplicatesOf(sourceId);
    if (children.length) {
      const error = new Error(
        'That question already has duplicates of its own. Merge those into it first.'
      );
      error.status = 409;
      throw error;
    }

    const carried = Number(source.times_asked) || 1;

    await faqQuestionRepository.update(sourceId, {
      duplicate_of: targetId,
      // Bản trùng luôn về 1 - chỉ đại diện mới giữ số của cả nhóm.
      times_asked: 1,
      reviewed_by: access.userId
    });
    const updatedTarget = await faqQuestionRepository.incrementTimesAsked(targetId, carried);

    // Gộp xong có thể vừa chạm ngưỡng - kiểm tra ngay để admin không phải chờ
    // một câu hỏi mới tình cờ kích hoạt nó.
    await this.maybeCreateAutoDraft(updatedTarget);

    return this.presentForAdmin(
      await faqQuestionRepository.findById(targetId), await this.getWithdrawWindowHours()
    );
  }

  /**
   * Chuyển một câu hỏi thành mục FAQ.
   *
   * Gọi faqService.createFromQuestion thay vì tự dựng - chỉ MỘT nơi trong dự án
   * biết cách tạo một mục FAQ.
   *
   * Mục mới luôn là NHÁP. Admin biên tập rồi mới bấm Publish ở trang FAQ; câu
   * hỏi gốc chỉ chuyển sang 'converted' sau khi mục đó đã thật sự lên trang.
   */
  async convertToFaq(id, data, access) {
    this.assertIsAdmin(access);

    const row = await faqQuestionRepository.findById(id);
    if (!row) {
      const error = new Error('Question not found.');
      error.status = 404;
      throw error;
    }
    if (row.converted_faq_id) {
      const error = new Error('This question already has a FAQ draft.');
      error.status = 409;
      throw error;
    }

    const settings = await this.getSettings();
    const answer = this.normalizeText(data && data.answer, 50000) || settings.auto_draft_answer;

    const faq = await faqService.createFromQuestion(row, {
      answer,
      authorId: access.userId,
      auto: false
    });

    await faqQuestionRepository.update(id, {
      converted_faq_id: faq.id,
      status: FaqQuestion.STATUS.REVIEWING,
      reviewed_by: access.userId
    });

    return {
      question: this.presentForAdmin(
        await faqQuestionRepository.findById(id), await this.getWithdrawWindowHours()
      ),
      faq: faqService.presentAdmin(faq)
    };
  }

  /**
   * Đánh dấu nhóm là ĐÃ XUẤT BẢN thành FAQ.
   *
   * Tách khỏi convertToFaq vì đây là hai thời điểm khác nhau: bản nháp được dựng
   * trước, còn 'converted' chỉ đúng khi mục FAQ đã lên trang công khai. Gọi từ
   * trang quản trị FAQ sau khi bấm Publish.
   */
  async markConverted(id, access) {
    this.assertIsAdmin(access);
    const row = await faqQuestionRepository.findById(id);
    if (!row || !row.converted_faq_id) return null;

    const updated = await faqQuestionRepository.update(id, {
      status: FaqQuestion.STATUS.CONVERTED,
      reviewed_by: access.userId
    });

    // Báo cho người đã hỏi rằng câu hỏi của họ nay đã có câu trả lời công khai.
    await this.notifyOwner(updated, 'status_changed', {
      statusLabel: this.statusLabel(FaqQuestion.STATUS.CONVERTED),
      fromLabel: this.statusLabel(row.status)
    });

    return this.presentForAdmin(updated, await this.getWithdrawWindowHours());
  }

  async bulkAction(ids, action, access) {
    this.assertIsAdmin(access);

    const list = Array.isArray(ids) ? ids.filter(Boolean).map(String) : [];
    if (!list.length) {
      const error = new Error('Select at least one question.');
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
          await this.remove(id, access, { batchId });
          affected += 1;
        } catch (error) {
          blocked.push({ id, reason: error.message });
        }
      }
      return { action, affected, blocked, batchId };
    }

    const status = action === 'resolve'
      ? FaqQuestion.STATUS.RESOLVED
      : FaqQuestion.STATUS.ARCHIVED;

    const affected = await faqQuestionRepository.updateMany(list, {
      status,
      reviewed_by: access.userId
    });
    return { action, affected };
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
      reason: admin ? null : 'Only administrators can manage the question queue.'
    });
  }

  lifecycleContext(access, extra = {}) {
    return new LifecycleContext({
      permission: this.lifecyclePermission(access),
      adapter: faqQuestionLifecycleAdapter,
      strategy: faqQuestionLifecycleAdapter.strategy,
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
  async remove(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);

    await lifecycleEngine.transition({
      entityType: 'faq_question',
      entityId: id,
      event: LC_EVENTS.DELETE_APPROVED,
      toLifecycleState: LC_STATES.DELETE_APPROVED
    }, context);

    await lifecycleEngine.transition({
      entityType: 'faq_question',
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
      entityType: 'faq_question',
      entityId: id,
      event: LC_EVENTS.RESTORED,
      toLifecycleState: LC_STATES.ACTIVE
    }, context);
    return { id, restored: true };
  }

  /** Những phiếu đang nằm trong Thùng rác. */
  async findTrash(access) {
    this.assertIsAdmin(access);
    const rows = await faqQuestionRepository.findByLifecycleState(LC_STATES.TRASH);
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
    const events = await lifecycleEngine.getTimeline('faq_question', id);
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

  async getSummary(access) {
    this.assertIsAdmin(access);

    const settings = await this.getSettings();
    const [byStatus, topAsked, needReview] = await Promise.all([
      faqQuestionRepository.countByStatus(),
      faqQuestionRepository.findTopAsked({ limit: 5, minTimes: 2 }),
      faqQuestionRepository.findNeedingReview(settings.duplicate_threshold, { limit: 50 })
    ]);

    return {
      byStatus,
      total: Object.values(byStatus).reduce((sum, n) => sum + n, 0),
      pending: byStatus[FaqQuestion.STATUS.PENDING] || 0,
      reviewing: byStatus[FaqQuestion.STATUS.REVIEWING] || 0,
      converted: byStatus[FaqQuestion.STATUS.CONVERTED] || 0,
      needReview: needReview.length,
      duplicateThreshold: settings.duplicate_threshold,
      autoDraftEnabled: !!settings.auto_draft_enabled,
      topAsked: topAsked.map(r => ({
        id: r.id,
        ticketNumber: r.ticket_number,
        title: r.title,
        timesAsked: Number(r.times_asked) || 1,
        status: r.status,
        statusLabel: this.statusLabel(r.status)
      }))
    };
  }
}

module.exports = new FaqQuestionService();
