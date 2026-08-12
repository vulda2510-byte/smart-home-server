'use strict';

const announcementRepository = require('../repositories/announcement.repository');
const recipeService = require('./recipe.service');
const settingService = require('./setting.service');
const mail = require('../config/mail');
const logger = require('../config/logger');
// Epic 1, Sprint B Phần 3.5: xoá / khôi phục / xoá vĩnh viễn đi qua nền tảng
// vòng đời dùng chung. Quy trình duyệt & phát hành KHÔNG đổi.
const lifecycleEngine = require('./lifecycleEngine.service');
const announcementLifecycleAdapter = require('./announcementLifecycle.adapter');
const { LifecycleContext } = require('./lifecycleContext');
const { Announcement, LifecycleEvent } = require('../models');

/**
 * ==================================================================
 * ANNOUNCEMENT (Sprint 6)
 * ==================================================================
 *
 * Announcement là TÍNH NĂNG người dùng nhìn thấy; "Notification" chỉ là tên
 * gọi hạ tầng của cùng một cấu trúc. Vì vậy chỉ có MỘT bộ bảng, MỘT service và
 * MỘT tầng quyền - không có module notification thứ hai chạy song song.
 *
 *   Announcement            do người dùng / admin soạn tay  -> phải qua duyệt
 *   Activity Notification   hệ thống tự sinh (bài được duyệt, có giải...)
 *   System Notification     hệ thống tự sinh (gói sắp hết hạn, nhắc đọc...)
 *   Global Notification     gửi toàn site (chỉ VIP đề xuất, admin duyệt)
 *
 * ------------------------------------------------------------------
 * MA TRẬN QUYỀN
 * ------------------------------------------------------------------
 *   Guest    : không nhận, không tạo.
 *   Free     : NHẬN thông báo, không tạo.
 *   Premium  : tạo Recipe / Tips / Contest.  10/ngày, 40/tuần.  KHÔNG Global.
 *   VIP      : thêm Global.                  30/ngày, 100/tuần. Global 2/ngày, 5/tuần.
 *   Admin    : không giới hạn; duyệt / từ chối / phát hành / xoá / gửi email.
 *
 * Premium và VIP KHÔNG BAO GIỜ tự phát hành: mọi thông báo họ tạo đều vào
 * trạng thái `pending` chờ admin. Chỉ admin được chọn kênh có Email.
 *
 * ------------------------------------------------------------------
 * QUYỀN LẤY TỪ ĐÂU
 * ------------------------------------------------------------------
 * Dùng lại NGUYÊN VẸN recipeService.resolveViewerAccess (nguồn quyền chung của
 * cả Recipe / Tip / Contest) và thang cấp gói suy từ `membership_plans.price` -
 * module này KHÔNG tự đọc users.role và KHÔNG viết lại bảng phân quyền nào.
 */

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Gia tri mac dinh - CHI dung khi Control Center chua doc duoc (an toan du
// phong). Nguon that su la settingService.getAnnouncementSettings() (Sprint
// 9 Part 4), dieu chinh duoc tai /admin/website-settings ma khong can sua code.
// Hạn lưu trữ theo đề bài: 30 ngày kể từ lúc phát hành, đã đọc hay chưa cũng vậy.
const DEFAULT_RETENTION_DAYS = 30;
// Nhắc đọc khi thông báo CHƯA ĐỌC đã 29 ngày tuổi - tức trước hạn đúng 1 ngày.
const DEFAULT_REMINDER_AFTER_DAYS = 29;
// Báo gói sắp hết hạn trước 7 ngày.
const DEFAULT_SUBSCRIPTION_WARNING_DAYS = 7;
const DEFAULT_INBOX_EXCERPT_LENGTH = 160;
const DEFAULT_PAGE_SIZE = 20;

/**
 * Hạn mức tạo thông báo, khoá theo CẤP GÓI SUY RA TỪ GIÁ chứ không theo tên
 * gói: 'paid' = gói trả phí thấp nhất (Premium), 'top' = gói đắt nhất (VIP).
 * Đổi tên gói trong DB không làm sai hạn mức.
 */
const DEFAULT_CREATION_LIMITS = Object.freeze({
  paid: { daily: 10, weekly: 40, global: null },
  top: { daily: 30, weekly: 100, global: { daily: 2, weekly: 5 } }
});

// Loại thông báo mỗi cấp được phép tạo.
const ALLOWED_TYPES = Object.freeze({
  paid: [Announcement.TYPES.RECIPE, Announcement.TYPES.TIPS, Announcement.TYPES.CONTEST],
  top: [
    Announcement.TYPES.RECIPE, Announcement.TYPES.TIPS,
    Announcement.TYPES.CONTEST, Announcement.TYPES.GLOBAL
  ],
  admin: Object.values(Announcement.TYPES)
});

// Nhãn hiển thị - khai báo một chỗ cho cả chuông, trang Profile và trang admin.
const TYPE_LABELS = Object.freeze({
  recipe: 'Recipe Announcement',
  tips: 'Tips Announcement',
  contest: 'Contest Announcement',
  system: 'System Update',
  global: 'Global Announcement'
});

// Đường dẫn hành động suy từ nguồn sinh ra thông báo.
const SOURCE_LINKS = Object.freeze({
  recipe: id => `/recipes/detail/${id}`,
  tip: id => `/tips/detail/${id}`,
  contest: id => `/contests/detail/${id}`,
  contest_winner: id => `/contests/detail/${id}`,
  contest_entry: id => `/contests/entries/detail/${id}`,
  subscription: () => '/profile/subscription',
  membership: () => '/profile/subscription',
  announcement: () => '/profile/announcements'
});

// Quét dọn chỉ chạy lại sau mỗi announcement.sweep_interval_minutes phút trong
// cùng một tiến trình. Đây KHÔNG phải scheduler / hàng đợi: nó bám vào request
// có sẵn, không có tiến trình nền.
const DEFAULT_SWEEP_INTERVAL_MINUTES = 10;
let lastSweepAt = 0;

class AnnouncementService {
  // ==================================================================
  // 1. QUYỀN
  // ==================================================================

  /** Dùng chung resolver của Recipe/Tip/Contest - không có nhánh quyền riêng. */
  async resolveViewerAccess(dbUser) {
    return recipeService.resolveViewerAccess(dbUser);
  }

  /**
   * Cấp của người dùng trong thang gói: 'admin' | 'top' | 'paid' | 'free'.
   * Suy từ GIÁ gói giống hệt contestService.assertScaleAllowed, nên không có
   * chuỗi 'premium' / 'vip' nào bị ghi cứng trong logic quyền.
   */
  async resolveTier(access) {
    if (!access || !access.isAuthenticated) return 'guest';
    if (access.isAdmin) return 'admin';

    const ladder = await recipeService.getPlanLadder();
    const topTier = ladder[ladder.length - 1];
    const cheapestPaid = recipeService.cheapestPaidTier(ladder);

    if (topTier && topTier.price > 0 && access.planPrice >= topTier.price) return 'top';
    if (cheapestPaid && access.planPrice >= cheapestPaid.price) return 'paid';
    return 'free';
  }

  get typeOptions() {
    return Object.values(Announcement.TYPES);
  }

  get statusOptions() {
    return Object.values(Announcement.STATUS);
  }

  get channelOptions() {
    return Object.values(Announcement.CHANNELS);
  }

  get audienceOptions() {
    return Object.values(Announcement.AUDIENCE);
  }

  typeLabel(type) {
    return TYPE_LABELS[type] || String(type || '').toUpperCase();
  }

  /** Loại thông báo người này được tạo (rỗng = không được tạo). */
  async allowedTypesFor(access) {
    const tier = await this.resolveTier(access);
    return ALLOWED_TYPES[tier] ? [...ALLOWED_TYPES[tier]] : [];
  }

  /** Hạn mức của người này; null = không giới hạn (admin). */
  async limitsFor(access, creationLimits = DEFAULT_CREATION_LIMITS) {
    const tier = await this.resolveTier(access);
    if (tier === 'admin') return null;
    return creationLimits[tier] || null;
  }

  assertAuthenticated(access) {
    if (!access || !access.isAuthenticated || !access.userId) {
      throw httpError('You need to sign in to use announcements.', 401);
    }
  }

  assertIsAdmin(access) {
    if (!access || !access.isAdmin) {
      throw httpError('Only administrators can perform this action.', 403);
    }
  }

  /**
   * Người này có được TẠO thông báo không.
   * Guest bị chặn ở 401, Free ở 403 - hai tình huống khác nhau nên hai mã khác nhau.
   */
  async assertCanCreate(access) {
    this.assertAuthenticated(access);
    const types = await this.allowedTypesFor(access);
    if (types.length === 0) {
      throw httpError(
        'Your plan cannot submit announcements. Upgrade to Premium or VIP to send them.',
        403
      );
    }
    return types;
  }

  // ==================================================================
  // 2. HẠN MỨC NGÀY / TUẦN
  // ==================================================================

  /** 00:00 hôm nay theo giờ máy chủ. */
  startOfToday(now = new Date()) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  /** Cửa sổ TRƯỢT 7 ngày - "tuần" không phụ thuộc vào thứ mấy trong tuần. */
  startOfWeekWindow(now = new Date()) {
    return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  }

  /**
   * Số thông báo đã dùng / hạn mức, cho cả loại thường lẫn Global.
   *
   * Đếm THẲNG trên bảng announcements (xem countBySenderSince) nên con số ở
   * đây luôn khớp với danh sách "Sent" mà người dùng nhìn thấy.
   */
  async getQuota(access, now = new Date()) {
    this.assertAuthenticated(access);

    const { creationLimits } = await settingService.getAnnouncementSettings();
    const limits = await this.limitsFor(access, creationLimits);
    const types = await this.allowedTypesFor(access);

    if (!limits) {
      return {
        unlimited: true,
        canCreate: types.length > 0,
        allowedTypes: types,
        daily: { used: 0, max: null, remaining: null },
        weekly: { used: 0, max: null, remaining: null },
        global: null
      };
    }

    const dayStart = this.startOfToday(now);
    const weekStart = this.startOfWeekWindow(now);

    const [dayUsed, weekUsed] = await Promise.all([
      announcementRepository.countBySenderSince(access.userId, dayStart),
      announcementRepository.countBySenderSince(access.userId, weekStart)
    ]);

    let globalQuota = null;
    if (limits.global) {
      const [gDay, gWeek] = await Promise.all([
        announcementRepository.countBySenderSince(access.userId, dayStart, { type: Announcement.TYPES.GLOBAL }),
        announcementRepository.countBySenderSince(access.userId, weekStart, { type: Announcement.TYPES.GLOBAL })
      ]);
      globalQuota = {
        daily: { used: gDay, max: limits.global.daily, remaining: Math.max(0, limits.global.daily - gDay) },
        weekly: { used: gWeek, max: limits.global.weekly, remaining: Math.max(0, limits.global.weekly - gWeek) }
      };
    }

    return {
      unlimited: false,
      canCreate: types.length > 0,
      allowedTypes: types,
      daily: { used: dayUsed, max: limits.daily, remaining: Math.max(0, limits.daily - dayUsed) },
      weekly: { used: weekUsed, max: limits.weekly, remaining: Math.max(0, limits.weekly - weekUsed) },
      global: globalQuota
    };
  }

  /**
   * Chặn vượt hạn mức. FAIL-CLOSED: kiểm tra ngay trước khi ghi, và Global có
   * hạn mức RIÊNG chồng lên hạn mức chung (một Global tiêu cả hai suất).
   */
  async assertWithinQuota(access, type, now = new Date()) {
    const quota = await this.getQuota(access, now);
    if (quota.unlimited) return quota;

    if (quota.daily.remaining <= 0) {
      throw httpError(
        `You have reached your daily limit of ${quota.daily.max} announcements. Try again tomorrow.`,
        429
      );
    }
    if (quota.weekly.remaining <= 0) {
      throw httpError(
        `You have reached your weekly limit of ${quota.weekly.max} announcements.`,
        429
      );
    }

    if (type === Announcement.TYPES.GLOBAL) {
      if (!quota.global) {
        throw httpError('Your plan cannot send global announcements.', 403);
      }
      if (quota.global.daily.remaining <= 0) {
        throw httpError(
          `You have reached your daily limit of ${quota.global.daily.max} global announcements.`,
          429
        );
      }
      if (quota.global.weekly.remaining <= 0) {
        throw httpError(
          `You have reached your weekly limit of ${quota.global.weekly.max} global announcements.`,
          429
        );
      }
    }

    return quota;
  }

  // ==================================================================
  // 3. TẠO & LUỒNG DUYỆT
  // ==================================================================

  normalizeText(value, max) {
    const text = String(value ?? '').trim();
    return max ? text.slice(0, max) : text;
  }

  /**
   * Chuẩn hoá dữ liệu ghi. Mọi trường quyết định quyền lực (status, channel,
   * audience, approved_at...) đều bị LOẠI ở đây - client không bao giờ tự đặt
   * được chúng, kể cả khi gửi thẳng vào API.
   */
  sanitizeWritePayload(data = {}) {
    return {
      title: this.normalizeText(data.title, 255),
      content: this.normalizeText(data.content, 20000),
      type: data.type,
      source_type: data.source_type ? this.normalizeText(data.source_type, 50) : null,
      source_id: data.source_id ? this.normalizeText(data.source_id, 100) : null
    };
  }

  /**
   * TẠO một thông báo.
   *
   * Premium/VIP -> luôn `pending`, luôn kênh `website`.
   * Admin       -> được chọn kênh (kể cả Email) và được phát hành ngay.
   */
  async create(data = {}, access) {
    const allowedTypes = await this.assertCanCreate(access);

    const payload = this.sanitizeWritePayload(data);
    if (!payload.title) throw httpError('Title is required.', 400);
    if (!payload.content) throw httpError('Content is required.', 400);

    const type = payload.type || Announcement.TYPES.SYSTEM;
    if (!allowedTypes.includes(type)) {
      throw httpError(
        `Your plan can only send: ${allowedTypes.map(t => this.typeLabel(t)).join(', ')}.`,
        403
      );
    }

    await this.assertWithinQuota(access, type);

    // ---- Kênh gửi: CHỈ admin được chọn Email ----
    let channel = Announcement.CHANNELS.WEBSITE;
    if (access.isAdmin && data.channel) {
      if (!this.channelOptions.includes(data.channel)) {
        throw httpError('Unknown delivery channel.', 400);
      }
      channel = data.channel;
    } else if (!access.isAdmin && data.channel && data.channel !== Announcement.CHANNELS.WEBSITE) {
      throw httpError(
        'Only administrators can send announcements by email. Submit it and an administrator will decide the delivery channel.',
        403
      );
    }

    // ---- Người nhận ----
    // Global luôn gửi toàn site. Các loại khác mặc định cũng là toàn site;
    // chỉ admin được thu hẹp về một hạng thành viên.
    let audience = Announcement.AUDIENCE.ALL;
    let audienceRole = null;
    if (access.isAdmin && data.audience === Announcement.AUDIENCE.ROLE && data.audience_role) {
      audience = Announcement.AUDIENCE.ROLE;
      audienceRole = this.normalizeText(data.audience_role, 50).toLowerCase();
    }

    // ---- Trạng thái: người dùng KHÔNG BAO GIỜ tự phát hành ----
    const isAdmin = !!access.isAdmin;
    const now = new Date();
    const publishNow = isAdmin && data.publish !== false;

    const created = await announcementRepository.create({
      type,
      source_type: payload.source_type,
      source_id: payload.source_id,
      sender_id: access.userId,
      title: payload.title,
      content: payload.content,
      audience,
      audience_role: audienceRole,
      audience_user_id: null,
      channel,
      status: publishNow ? Announcement.STATUS.APPROVED : Announcement.STATUS.PENDING,
      is_automatic: false,
      reviewed_by: isAdmin ? access.userId : null,
      approved_at: isAdmin ? now : null
    });

    if (publishNow) {
      return this.publish(created.id, access);
    }
    return announcementRepository.findById(created.id);
  }

  /** Bản ghi phải tồn tại - dùng chung cho mọi thao tác quản trị. */
  async getOrFail(id) {
    const found = await announcementRepository.findById(id);
    if (!found) throw httpError('Announcement not found.', 404);
    return found;
  }

  /**
   * DUYỆT (không phát hành ngay).
   * Tách khỏi publish để admin duyệt trước rồi chọn kênh sau, đúng luồng
   * "Approved -> Published" của đề bài.
   */
  async approve(id, access, { channel = null } = {}) {
    this.assertIsAdmin(access);
    const announcement = await this.getOrFail(id);

    if (announcement.status === Announcement.STATUS.PUBLISHED) {
      throw httpError('This announcement has already been published.', 409);
    }

    const patch = {
      status: Announcement.STATUS.APPROVED,
      reviewed_by: access.userId,
      approved_at: new Date(),
      reject_reason: null
    };
    if (channel) {
      if (!this.channelOptions.includes(channel)) throw httpError('Unknown delivery channel.', 400);
      patch.channel = channel;
    }

    await announcementRepository.update(id, patch);
    await this.notifyAuthorReviewed(announcement, true, null);
    return announcementRepository.findById(id);
  }

  /**
   * PHÁT HÀNH: chốt kênh, tính hạn lưu trữ và dựng danh sách người nhận.
   * Đây là nơi DUY NHẤT sinh ra dòng announcement_recipients.
   */
  async publish(id, access, { channel = null } = {}) {
    this.assertIsAdmin(access);
    const announcement = await this.getOrFail(id);

    if (announcement.status === Announcement.STATUS.PUBLISHED) {
      throw httpError('This announcement has already been published.', 409);
    }
    if (announcement.status === Announcement.STATUS.REJECTED) {
      throw httpError('A rejected announcement cannot be published. Approve it first.', 409);
    }

    const now = new Date();
    const finalChannel = channel || announcement.channel;
    if (!this.channelOptions.includes(finalChannel)) {
      throw httpError('Unknown delivery channel.', 400);
    }

    const { retentionDays } = await settingService.getAnnouncementSettings();
    await announcementRepository.update(id, {
      status: Announcement.STATUS.PUBLISHED,
      channel: finalChannel,
      reviewed_by: access.userId,
      approved_at: announcement.approved_at || now,
      published_at: now,
      expires_at: this.expiryFrom(now, retentionDays)
    });

    const published = await announcementRepository.findById(id);
    await this.deliver(published);

    // Tác giả được báo khi thông báo của họ lên sóng (không tự báo cho admin).
    if (!announcement.approved_at) {
      await this.notifyAuthorReviewed(published, true, null);
    }
    return published;
  }

  /** TỪ CHỐI: nêu lý do và báo lại cho tác giả. */
  async reject(id, reason, access) {
    this.assertIsAdmin(access);
    const announcement = await this.getOrFail(id);

    if (announcement.status === Announcement.STATUS.PUBLISHED) {
      throw httpError('A published announcement cannot be rejected. Archive it instead.', 409);
    }

    await announcementRepository.update(id, {
      status: Announcement.STATUS.REJECTED,
      reviewed_by: access.userId,
      reject_reason: this.normalizeText(reason, 2000) || null,
      approved_at: null
    });

    const rejected = await announcementRepository.findById(id);
    await this.notifyAuthorReviewed(rejected, false, rejected.reject_reason);
    return rejected;
  }

  /** CẤT ĐI: rút khỏi hộp thư mọi người nhưng giữ lại lịch sử. */
  async archive(id, access) {
    this.assertIsAdmin(access);
    await this.getOrFail(id);
    await announcementRepository.update(id, { status: Announcement.STATUS.ARCHIVED });
    return announcementRepository.findById(id);
  }

  // ==================================================================
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.5)
  //
  //     Quyền do adapter.permissionFor() đóng gói; engine chỉ ĐỌC kết quả và
  //     không bao giờ tự suy ra vai trò (Sprint A Quyết định 9).
  // ==================================================================

  lifecycleContext(access, extra = {}) {
    return new LifecycleContext({
      permission: announcementLifecycleAdapter.permissionFor(access),
      adapter: announcementLifecycleAdapter,
      strategy: announcementLifecycleAdapter.strategy,
      source: LifecycleEvent.SOURCES.ADMIN,
      ...extra
    });
  }

  /**
   * Xoá = CHUYỂN VÀO THÙNG RÁC (active -> delete_approved -> trash).
   *
   * Hành vi nhìn từ ngoài KHÔNG đổi: trước đây cũng là xoá mềm, và hộp thư đọc
   * qua JOIN bắt buộc tới `announcements` nên thông báo biến mất khỏi hộp thư
   * người dùng y như cũ. Cái được thêm là dấu vết: ai xoá, lúc nào, thông báo
   * đó từng phát tới bao nhiêu người - và một đường quay lại.
   */
  async delete(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);

    await lifecycleEngine.transition({
      entityType: 'announcement',
      entityId: id,
      event: LifecycleEvent.EVENTS.DELETE_APPROVED,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.DELETE_APPROVED
    }, context);

    await lifecycleEngine.transition({
      entityType: 'announcement',
      entityId: id,
      event: LifecycleEvent.EVENTS.MOVED_TO_TRASH,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.TRASH
    }, context);

    // Giữ nguyên kiểu trả về cũ (boolean) để controller không phải đổi.
    return true;
  }

  /** Khôi phục từ Thùng rác. Không phát lại, không tạo thêm người nhận. */
  async restore(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);
    await lifecycleEngine.transition({
      entityType: 'announcement',
      entityId: id,
      event: LifecycleEvent.EVENTS.RESTORED,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.ACTIVE
    }, context);
    return { id, restored: true };
  }

  /** Xoá VĨNH VIỄN - kéo theo người nhận qua khoá ngoại CASCADE. */
  async purge(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);
    await lifecycleEngine.transition({
      entityType: 'announcement',
      entityId: id,
      event: LifecycleEvent.EVENTS.PURGED,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.PURGED
    }, context);
    return { id, purged: true };
  }

  /** Những thông báo đang nằm trong Thùng rác. */
  async findTrash(access) {
    this.assertIsAdmin(access);
    const rows = await announcementRepository.findByLifecycleState(
      LifecycleEvent.LIFECYCLE_STATES.TRASH
    );
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      type: row.type,
      status: row.status,
      channel: row.channel,
      publishedAt: row.published_at,
      deletedAt: row.deleted_at
    }));
  }

  /** Nhật ký vòng đời của MỘT thông báo. */
  async getLifecycleTimeline(id, access) {
    this.assertIsAdmin(access);
    const events = await lifecycleEngine.getTimeline('announcement', id);
    return events.map(e => ({
      event: e.event_type,
      label: LifecycleEvent.LABELS[e.event_type] || e.event_type,
      category: e.event_category,
      from: e.lifecycle_state_before,
      to: e.lifecycle_state_after,
      publicationFrom: e.publication_state_before,
      publicationTo: e.publication_state_after,
      reason: e.reason,
      actorId: e.actor_id,
      at: e.created_at
    }));
  }

  // ==================================================================
  // 4. GỬI ĐI (website + email)
  // ==================================================================

  expiryFrom(publishedAt, retentionDays = DEFAULT_RETENTION_DAYS) {
    return new Date(new Date(publishedAt).getTime() + retentionDays * 24 * 60 * 60 * 1000);
  }

  async getRetentionDays() {
    return (await settingService.getAnnouncementSettings()).retentionDays;
  }

  async getReminderAfterDays() {
    return (await settingService.getAnnouncementSettings()).reminderAfterDays;
  }

  get supportEmail() { return mail.SUPPORT_EMAIL; }

  /**
   * Dựng danh sách người nhận và gửi email nếu được phép.
   *
   * TUỲ CHỌN CỦA NGƯỜI DÙNG THẮNG LỰA CHỌN CỦA ADMIN:
   *   admin chọn Website + Email, người dùng tắt Email -> chỉ Website.
   *
   * Tắt "Receive Website Announcement" chỉ áp dụng cho thông báo PHÁT TOÀN SITE
   * (audience all / role). Thông báo cá nhân (bài của bạn bị từ chối, bạn đoạt
   * giải) vẫn luôn được gửi - đó là thông tin về chính nội dung của họ, tắt đi
   * thì người dùng không còn đường nào biết.
   */
  async deliver(announcement) {
    const targets = await announcementRepository.findDeliveryTargets({
      audience: announcement.audience,
      role: announcement.audience_role,
      userId: announcement.audience_user_id
    });

    const isBroadcast = announcement.audience !== Announcement.AUDIENCE.USER;
    const channelHasWebsite = announcement.channel === Announcement.CHANNELS.WEBSITE
      || announcement.channel === Announcement.CHANNELS.WEBSITE_EMAIL;
    const channelHasEmail = announcement.channel === Announcement.CHANNELS.EMAIL
      || announcement.channel === Announcement.CHANNELS.WEBSITE_EMAIL;

    const rows = [];
    const emailTargets = [];

    targets.forEach(user => {
      const profile = user.profile || {};
      // Người chưa có hồ sơ = chưa từng tắt gì -> mặc định BẬT cả hai.
      const allowWebsite = profile.allow_website_announcements === undefined
        ? true : !!profile.allow_website_announcements;
      const allowEmail = profile.allow_email_announcements === undefined
        ? true : !!profile.allow_email_announcements;

      const deliverWebsite = channelHasWebsite && (!isBroadcast || allowWebsite);
      const deliverEmail = channelHasEmail && allowEmail;

      // Cả hai kênh đều bị chặn -> không tạo dòng người nhận nào.
      if (!deliverWebsite && !deliverEmail) return;

      let deliveredChannel = Announcement.CHANNELS.WEBSITE;
      if (deliverWebsite && deliverEmail) deliveredChannel = Announcement.CHANNELS.WEBSITE_EMAIL;
      else if (deliverEmail) deliveredChannel = Announcement.CHANNELS.EMAIL;

      const row = {
        announcement_id: announcement.id,
        user_id: user.id,
        delivered_channel: deliveredChannel,
        read_at: null
      };
      rows.push(row);
      if (deliverEmail && user.email) emailTargets.push({ user, row });
    });

    await announcementRepository.bulkCreateRecipients(rows);

    // Email gửi qua ĐÚNG MỘT điểm nối (config/mail) nên hộp thư hệ thống chỉ
    // khai báo một lần cho toàn site.
    for (const target of emailTargets) {
      try {
        await mail.send({
          to: target.user.email,
          subject: announcement.title,
          text: announcement.content
        });
      } catch (error) {
        // Một địa chỉ hỏng không được làm hỏng cả đợt phát hành.
        logger.error(`[announcement] email to ${target.user.email} failed: ${error.message}`);
      }
    }

    if (emailTargets.length > 0) {
      const persisted = await announcementRepository.findRecipientsByAnnouncement(announcement.id);
      const emailedUserIds = new Set(emailTargets.map(t => t.user.id));
      const now = new Date();
      for (const recipient of persisted) {
        if (emailedUserIds.has(recipient.user_id) && !recipient.email_sent_at) {
          await announcementRepository.markRecipientEmailed(recipient.id, now);
        }
      }
    }

    return rows.length;
  }

  // ==================================================================
  // 5. THÔNG BÁO TỰ ĐỘNG
  // ==================================================================

  /**
   * Điểm phát duy nhất cho thông báo tự động.
   *
   * Tự động = không có người gửi, không qua vòng duyệt, phát hành ngay. Các
   * service khác (Recipe / Tip / Contest / Membership) chỉ gọi hàm này và
   * KHÔNG tự chạm vào bảng announcements.
   *
   * KHÔNG BAO GIỜ ném lỗi ra ngoài: một thông báo hỏng không được làm hỏng
   * hành động nghiệp vụ đã thành công (bài vẫn phải được duyệt).
   */
  async emit({
    type = Announcement.TYPES.SYSTEM,
    title,
    content,
    userId = null,
    role = null,
    sourceType = null,
    sourceId = null,
    channel = Announcement.CHANNELS.WEBSITE,
    dedupe = false,
    // false = tạo ở trạng thái 'approved' nhưng KHÔNG phát hành ngay: không
    // sinh recipient, không gửi email. Dùng cho Contest Winner Announcement
    // (Sprint 5) - admin phải xem trước rồi bấm Publish mới thật sự gửi đi.
    // Mọi lời gọi emit() khác đều để mặc định true, hành vi giữ nguyên như cũ.
    autoPublish = true
  }) {
    try {
      if (!title || !content) return null;
      if (userId === null && role === null && type !== Announcement.TYPES.GLOBAL
          && type !== Announcement.TYPES.SYSTEM) {
        return null;
      }

      if (dedupe && sourceType && sourceId) {
        const already = await announcementRepository.existsForSource(sourceType, sourceId, {
          audienceUserId: userId
        });
        if (already) return null;
      }

      const now = new Date();
      let audience = Announcement.AUDIENCE.ALL;
      if (userId) audience = Announcement.AUDIENCE.USER;
      else if (role) audience = Announcement.AUDIENCE.ROLE;

      const retentionDays = autoPublish
        ? (await settingService.getAnnouncementSettings()).retentionDays
        : DEFAULT_RETENTION_DAYS;

      const created = await announcementRepository.create({
        type,
        source_type: sourceType,
        source_id: sourceId ? String(sourceId) : null,
        sender_id: null, // hệ thống -> không tính vào hạn mức của ai
        title: this.normalizeText(title, 255),
        content: this.normalizeText(content, 20000),
        audience,
        audience_role: role,
        audience_user_id: userId,
        channel,
        status: autoPublish ? Announcement.STATUS.PUBLISHED : Announcement.STATUS.APPROVED,
        is_automatic: true,
        approved_at: now,
        published_at: autoPublish ? now : null,
        expires_at: autoPublish ? this.expiryFrom(now, retentionDays) : null
      });

      if (autoPublish) await this.deliver(created);
      return created;
    } catch (error) {
      logger.error(`[announcement] emit failed: ${error.message}`);
      return null;
    }
  }

  /**
   * Nội dung được duyệt / bị từ chối.
   * Một hàm cho cả Recipe, Tips và Contest - ba module không viết ba đoạn giống nhau.
   */
  async notifyContentReviewed({ module, approved, title, ownerId, sourceType, sourceId, reason = null }) {
    if (!ownerId) return null;

    const typeByModule = {
      recipe: Announcement.TYPES.RECIPE,
      tip: Announcement.TYPES.TIPS,
      tips: Announcement.TYPES.TIPS,
      contest: Announcement.TYPES.CONTEST
    };
    const label = { recipe: 'Recipe', tip: 'Tip', tips: 'Tip', contest: 'Contest' }[module] || 'Content';

    return this.emit({
      type: typeByModule[module] || Announcement.TYPES.SYSTEM,
      userId: ownerId,
      sourceType: sourceType || module,
      sourceId,
      title: approved ? `${label} approved: ${title}` : `${label} rejected: ${title}`,
      content: approved
        ? `Your ${label.toLowerCase()} "${title}" has been approved by an administrator and is now published.`
        : `Your ${label.toLowerCase()} "${title}" was not approved.${reason ? ` Reason: ${reason}` : ''} You can edit it and submit it again.`
    });
  }

  /** Thông báo của chính người dùng đã được duyệt / bị từ chối. */
  async notifyAuthorReviewed(announcement, approved, reason) {
    if (!announcement || !announcement.sender_id) return null;
    return this.emit({
      type: Announcement.TYPES.SYSTEM,
      userId: announcement.sender_id,
      sourceType: 'announcement',
      sourceId: announcement.id,
      title: approved
        ? `Announcement approved: ${announcement.title}`
        : `Announcement rejected: ${announcement.title}`,
      content: approved
        ? `Your announcement "${announcement.title}" has been approved by an administrator.`
        : `Your announcement "${announcement.title}" was rejected.${reason ? ` Reason: ${reason}` : ''}`
    });
  }

  /** Cuộc thi đã chốt giải - báo cho người đoạt giải. */
  async notifyContestWinner({ contestId, contestTitle, userId, rankLabel }) {
    return this.emit({
      type: Announcement.TYPES.CONTEST,
      userId,
      sourceType: 'contest_winner',
      sourceId: contestId,
      title: `You won ${rankLabel} in ${contestTitle}`,
      content: `Congratulations! You have been selected as ${rankLabel} in the contest "${contestTitle}".`
    });
  }

  // ------------------------------------------------------------------
  // CONTEST WINNER ANNOUNCEMENT (Sprint 5 completion pass)
  //
  // Khác với notifyContestWinner() ở trên (một lời nhắn CÁ NHÂN, tự động phát
  // hành ngay cho riêng người thắng cuộc), đây là bản THÔNG BÁO CÔNG KHAI gửi
  // cho cả người thắng, người tham gia và chủ cuộc thi - và admin phải xem
  // trước rồi bấm Publish mới thật sự gửi đi (đề bài: "Admin may preview
  // Announcement before publishing", "Email delivery ONLY if Admin explicitly
  // enables Email").
  //
  // Khoá nguồn 'contest_winner_announcement:<contestId>:<rank>' gắn MỘT hạng
  // của MỘT cuộc thi với đúng một lô thông báo, để "thay giải" luôn thay được
  // announcement cũ thay vì cộng dồn.
  //
  // Announcement.AUDIENCE chỉ có 'all' / 'role' / 'user' (một người) - không có
  // kiểu "danh sách người nhận tuỳ ý". Thay vì thêm một audience mới (đụng
  // schema), mỗi người nhận được ghi thành MỘT dòng announcement audience='user'
  // dùng chung sourceId - vẫn đi qua đúng một hàm emit(), không có đường ghi dữ
  // liệu thứ hai.
  // ------------------------------------------------------------------

  contestWinnerAnnouncementSource(contestId, rank) {
    return `${contestId}:${rank}`;
  }

  /**
   * Dọn các dòng CŨ của cùng một hạng trước khi ghi lô mới - đúng nghĩa "Replace
   * Announcement" ở Part 3.
   *   - Đã published (đã gửi cho ai đó rồi) -> archive để giữ lịch sử, dùng lại
   *     archive() có sẵn của Sprint 6, không viết logic xoá riêng.
   *   - Còn pending/approved (chưa ai thấy) -> xoá thẳng, không có gì phải giữ.
   */
  async supersedeSource(sourceType, sourceId) {
    const rows = await announcementRepository.findAllForSource(sourceType, sourceId);
    for (const row of rows) {
      if (row.status === Announcement.STATUS.PUBLISHED) {
        await announcementRepository.update(row.id, { status: Announcement.STATUS.ARCHIVED });
      } else if (row.status !== Announcement.STATUS.ARCHIVED) {
        await announcementRepository.delete(row.id);
      }
    }
  }

  /**
   * Tạo lô Contest Winner Announcement cho MỘT hạng - chưa phát hành.
   * `recipientUserIds` do contestService dựng (người thắng + người tham gia +
   * chủ cuộc thi) - announcementService không tự biết thế nào là "một cuộc thi".
   */
  async createContestWinnerAnnouncement({
    contestId, rank, contestTitle, rankLabel, winnerUsername, prize, recipientUserIds = []
  }) {
    const sourceId = this.contestWinnerAnnouncementSource(contestId, rank);
    await this.supersedeSource('contest_winner_announcement', sourceId);

    const title = `${contestTitle} — Winner Announced: ${rankLabel}`;
    const content = `${winnerUsername ? `@${winnerUsername}` : 'A member'} has been named ${rankLabel} `
      + `in the contest "${contestTitle}"${prize ? `, winning: ${prize}` : ''}.`;

    const uniqueRecipients = [...new Set(recipientUserIds.filter(Boolean))];
    const created = [];
    for (const userId of uniqueRecipients) {
      // autoPublish: false -> nằm ở 'approved', không sinh recipient, không gửi
      // email, cho tới khi admin bấm Publish (publishContestWinnerAnnouncement).
      const row = await this.emit({
        type: Announcement.TYPES.CONTEST,
        userId,
        sourceType: 'contest_winner_announcement',
        sourceId,
        title,
        content,
        autoPublish: false
      });
      if (row) created.push(row);
    }

    return { sourceId, title, content, recipientCount: created.length, announcementIds: created.map(r => r.id) };
  }

  /** Gỡ giải (Part 3: "Remove winner") - không có gì để phát nữa, chỉ dọn. */
  async retractContestWinnerAnnouncement(contestId, rank) {
    const sourceId = this.contestWinnerAnnouncementSource(contestId, rank);
    await this.supersedeSource('contest_winner_announcement', sourceId);
  }

  /** Bản xem trước cho trang quản trị (Part 6: "Announcement preview"). */
  async getContestWinnerAnnouncementPreview(contestId, rank) {
    const sourceId = this.contestWinnerAnnouncementSource(contestId, rank);
    const rows = await announcementRepository.findAllForSource('contest_winner_announcement', sourceId);
    if (rows.length === 0) return null;

    const primary = rows[0];
    const published = rows.filter(r => r.status === Announcement.STATUS.PUBLISHED).length;
    return {
      ...this.presentAnnouncement(primary, { recipientCount: rows.length }),
      // Trạng thái CHUNG của cả lô: đã gửi hết, gửi một phần, hay chưa gửi gì.
      // (Trường hợp bình thường cả lô cùng trạng thái vì luôn publish đồng loạt;
      // "partially_published" chỉ có thể xảy ra nếu một dòng gửi lỗi.)
      batchStatus: published === 0 ? primary.status : (published === rows.length ? 'published' : 'partially_published')
    };
  }

  /**
   * Phát hành lô Contest Winner Announcement (Part 6: "Publish Announcement
   * button"). `channel` do admin chọn ngay tại đây - đúng yêu cầu "Email
   * delivery ONLY if Admin explicitly enables Email"; không truyền nghĩa là
   * chỉ Website.
   *
   * Dùng lại NGUYÊN VẸN this.publish() của Sprint 6 cho từng dòng - không viết
   * lại logic phát hành / gửi email ở đây.
   */
  async publishContestWinnerAnnouncement(contestId, rank, access, { channel } = {}) {
    this.assertIsAdmin(access);
    const sourceId = this.contestWinnerAnnouncementSource(contestId, rank);
    const rows = await announcementRepository.findAllForSource('contest_winner_announcement', sourceId);
    const pending = rows.filter(r => r.status !== Announcement.STATUS.PUBLISHED
      && r.status !== Announcement.STATUS.ARCHIVED);

    if (pending.length === 0) {
      throw httpError('There is no pending winner announcement to publish for this rank.', 404);
    }
    for (const row of pending) {
      await this.publish(row.id, access, { channel });
    }
    return this.getContestWinnerAnnouncementPreview(contestId, rank);
  }

  /**
   * HALL OF FAME (Sprint 5 Extension) - Activity Notification, KHÔNG phải
   * Announcement.
   *
   * Đề bài nói rõ: "Winner CRUD should create Activity Notification, NOT
   * Announcement" và "Do NOT automatically create Announcement". Vì vậy hàm
   * này đi qua đúng emit() - phát ngay, gửi riêng cho người thắng - chứ không
   * đụng tới createContestWinnerAnnouncement (vốn là bản tin công khai phải
   * qua duyệt).
   *
   * `channel` do ADMIN chọn: mặc định chỉ Website; muốn kèm email thì tầng
   * trên truyền 'website_email'. Không vai trò nào khác gọi tới đây được vì
   * hallOfFameService đã chặn bằng assertIsAdmin trước đó.
   */
  async notifyHallOfFame({
    action, userId, winnerId, contestTitle, rankLabel, reason = null, channel = null
  }) {
    if (!userId) return null;

    const messages = {
      published: {
        title: 'Winner Published',
        content: `Congratulations! Your achievement as ${rankLabel} in "${contestTitle}" has been published in the Hall of Fame.`
      },
      hidden: {
        title: 'Winner Updated',
        content: `Your Hall of Fame entry for "${contestTitle}" is no longer shown publicly.`
      },
      updated: {
        title: 'Winner Updated',
        content: `Your winner information for "${contestTitle}" has been updated.`
      },
      prize_updated: {
        title: 'Prize Updated',
        content: `Your prize information for "${contestTitle}" has been updated.`
      },
      featured: {
        title: 'Winner Updated',
        content: `Your Hall of Fame entry for "${contestTitle}" is now featured.`
      },
      unfeatured: {
        title: 'Winner Updated',
        content: `Your Hall of Fame entry for "${contestTitle}" is no longer featured.`
      },
      revoked: {
        title: 'Winner Revoked',
        content: `Your Hall of Fame award for "${contestTitle}" has been revoked.`
          + `${reason ? `\n\nReason:\n${reason}` : ''}`
      },
      restored: {
        title: 'Winner Restored',
        content: `Your Hall of Fame award for "${contestTitle}" has been restored.`
      }
    };

    const message = messages[action];
    if (!message) return null;

    return this.emit({
      type: Announcement.TYPES.CONTEST,
      userId,
      sourceType: 'hall_of_fame',
      // ID bản ghi người thắng - ổn định, không đổi khi admin sửa tiêu đề cuộc
      // thi. KHÔNG bật dedupe: một giải có thể bị ẩn rồi hiện lại nhiều lần và
      // lần nào người thắng cũng phải được báo.
      sourceId: winnerId || null,
      title: message.title,
      content: message.content,
      channel: channel || Announcement.CHANNELS.WEBSITE
    });
  }

  /** Nâng cấp gói / gia hạn - phân biệt bằng cờ `renewed`. */
  async notifyMembershipChanged({ userId, planName, renewed = false, endDate = null }) {
    const until = endDate ? ` It is valid until ${new Date(endDate).toDateString()}.` : '';
    return this.emit({
      type: Announcement.TYPES.SYSTEM,
      userId,
      sourceType: 'membership',
      sourceId: userId,
      title: renewed ? `Subscription renewed: ${planName}` : `Membership upgraded: ${planName}`,
      content: renewed
        ? `Your ${planName} membership has been renewed.${until}`
        : `Welcome to ${planName}. Your new benefits are active right away.${until}`
    });
  }

  // ==================================================================
  // 6. HỘP THÔNG BÁO CỦA NGƯỜI DÙNG
  // ==================================================================

  /**
   * Một thẻ thông báo trong chuông / trang Profile.
   * Chứa đủ mọi trường đề bài yêu cầu: avatar, tên, vai trò, loại, tiêu đề,
   * nội dung rút gọn, thời điểm, trạng thái đọc và đường dẫn hành động.
   */
  presentInboxCard(recipient, excerptLength = DEFAULT_INBOX_EXCERPT_LENGTH) {
    const plain = typeof recipient.toJSON === 'function' ? recipient.toJSON() : recipient;
    const announcement = plain.announcement || {};
    const sender = announcement.sender || null;
    const profile = sender && sender.profile ? sender.profile : null;

    const displayName = profile && (profile.first_name || profile.last_name)
      ? [profile.first_name, profile.last_name].filter(Boolean).join(' ')
      : (sender ? sender.username : 'James Thew');

    const content = String(announcement.content || '');

    return {
      id: plain.id,                       // id DÒNG NGƯỜI NHẬN (đọc / xoá dùng id này)
      announcementId: announcement.id,
      type: announcement.type,
      typeLabel: this.typeLabel(announcement.type),
      title: announcement.title,
      content,
      excerpt: content.length > excerptLength
        ? `${content.slice(0, excerptLength - 3)}…`
        : content,
      createdAt: announcement.published_at || announcement.created_at || plain.created_at,
      expiresAt: announcement.expires_at || null,
      isRead: !!plain.read_at,
      readAt: plain.read_at || null,
      deliveredChannel: plain.delivered_channel,
      isAutomatic: !!announcement.is_automatic,
      sender: {
        id: sender ? sender.id : null,
        name: displayName,
        role: sender ? sender.role : 'system',
        avatarUrl: profile ? profile.avatar_url : null,
        isSystem: !sender
      },
      actionUrl: this.buildActionUrl(announcement),
      actionLabel: this.buildActionLabel(announcement)
    };
  }

  buildActionUrl(announcement) {
    const builder = SOURCE_LINKS[announcement.source_type];
    if (builder && announcement.source_id) return builder(announcement.source_id);
    if (builder) return builder(null);
    return '/profile/announcements';
  }

  buildActionLabel(announcement) {
    const labels = {
      recipe: 'View recipe',
      tip: 'View tip',
      contest: 'View contest',
      contest_winner: 'View contest',
      contest_entry: 'View entry',
      subscription: 'View subscription',
      membership: 'View subscription',
      announcement: 'View announcements'
    };
    return labels[announcement.source_type] || 'View details';
  }

  async getInbox(access, filters = {}) {
    this.assertAuthenticated(access);
    await this.runRetentionSweep();

    const announcementSettings = await settingService.getAnnouncementSettings();
    const readState = ['unread', 'read'].includes(filters.tab) ? filters.tab : 'all';
    const limit = Math.min(
      Math.max(parseInt(filters.limit, 10) || announcementSettings.defaultPageSize, 1), 50
    );
    const page = Math.max(parseInt(filters.page, 10) || 1, 1);

    const result = await announcementRepository.findInbox(access.userId, {
      readState,
      type: filters.type && this.typeOptions.includes(filters.type) ? filters.type : '',
      page,
      limit
    });

    return {
      count: result.count,
      page,
      limit,
      rows: result.rows.map(row => this.presentInboxCard(row, announcementSettings.inboxExcerptLength))
    };
  }

  async getUnreadCount(access) {
    if (!access || !access.isAuthenticated) return 0; // Guest không nhận gì
    return announcementRepository.countUnread(access.userId);
  }

  async markRead(recipientId, access) {
    this.assertAuthenticated(access);
    const recipient = await announcementRepository.findRecipient(recipientId, access.userId);
    if (!recipient) throw httpError('Announcement not found.', 404);
    if (recipient.read_at) return { changed: false, readAt: recipient.read_at };

    const readAt = new Date();
    await announcementRepository.markRead(recipientId, access.userId, readAt);
    return { changed: true, readAt };
  }

  async markAllRead(access) {
    this.assertAuthenticated(access);
    const updated = await announcementRepository.markAllRead(access.userId, new Date());
    return { updated };
  }

  /** Xoá thủ công - chỉ ảnh hưởng chính người dùng này. */
  async deleteFromInbox(recipientId, access) {
    this.assertAuthenticated(access);
    const removed = await announcementRepository.deleteRecipient(recipientId, access.userId);
    if (!removed) throw httpError('Announcement not found.', 404);
    return true;
  }

  async getSettings(access) {
    this.assertAuthenticated(access);
    const profile = await announcementRepository.findSettings(access.userId);
    return {
      allowWebsite: profile ? !!profile.allow_website_announcements : true,
      allowEmail: profile ? !!profile.allow_email_announcements : true,
      supportEmail: mail.SUPPORT_EMAIL
    };
  }

  async updateSettings(data = {}, access) {
    this.assertAuthenticated(access);
    const patch = {};
    if (data.allowWebsite !== undefined) {
      patch.allow_website_announcements = data.allowWebsite === true || data.allowWebsite === 'true';
    }
    if (data.allowEmail !== undefined) {
      patch.allow_email_announcements = data.allowEmail === true || data.allowEmail === 'true';
    }
    if (Object.keys(patch).length === 0) throw httpError('Nothing to update.', 400);

    await announcementRepository.saveSettings(access.userId, patch);
    return this.getSettings(access);
  }

  // ==================================================================
  // 7. TRANG PROFILE > ANNOUNCEMENT
  // ==================================================================

  presentAnnouncement(announcement, { recipientCount = null, readCount = null } = {}) {
    const plain = typeof announcement.toJSON === 'function' ? announcement.toJSON() : announcement;
    const sender = plain.sender || null;
    const profile = sender && sender.profile ? sender.profile : null;

    return {
      id: plain.id,
      type: plain.type,
      typeLabel: this.typeLabel(plain.type),
      title: plain.title,
      content: plain.content,
      status: plain.status,
      channel: plain.channel,
      audience: plain.audience,
      audienceRole: plain.audience_role,
      isAutomatic: !!plain.is_automatic,
      rejectReason: plain.reject_reason || null,
      createdAt: plain.created_at,
      approvedAt: plain.approved_at,
      publishedAt: plain.published_at,
      expiresAt: plain.expires_at,
      sender: sender ? {
        id: sender.id,
        name: profile && (profile.first_name || profile.last_name)
          ? [profile.first_name, profile.last_name].filter(Boolean).join(' ')
          : sender.username,
        username: sender.username,
        role: sender.role,
        avatarUrl: profile ? profile.avatar_url : null
      } : null,
      recipientCount,
      readCount
    };
  }

  /** Thông báo NGƯỜI DÙNG NÀY đã gửi (Sent / Pending / Rejected). */
  async getMySubmissions(access, filters = {}) {
    this.assertAuthenticated(access);

    const statusFilter = this.statusOptions.includes(filters.status) ? filters.status : null;
    const scope = { senderId: access.userId, isAutomatic: false };
    if (statusFilter) scope.status = statusFilter;

    const { defaultPageSize } = await settingService.getAnnouncementSettings();
    const result = await announcementRepository.findAll(
      { page: filters.page, limit: filters.limit || defaultPageSize, search: filters.search, sort: filters.sort },
      scope
    );

    return {
      count: result.count,
      rows: result.rows.map(row => this.presentAnnouncement(row))
    };
  }

  /**
   * Số liệu trang Profile > Announcement.
   * CHỈ của người dùng hiện tại - không có truy vấn toàn site nào ở đây.
   */
  async getOverview(access) {
    this.assertAuthenticated(access);
    await this.runRetentionSweep();

    const [inbox, byStatus, quota] = await Promise.all([
      announcementRepository.countInboxByReadState(access.userId),
      announcementRepository.countByStatus({ senderId: access.userId, isAutomatic: false }),
      this.getQuota(access)
    ]);

    const sent = (byStatus[Announcement.STATUS.PUBLISHED] || 0);
    return {
      unread: inbox.unread,
      read: inbox.read,
      total: inbox.unread + inbox.read,
      sent,
      pending: byStatus[Announcement.STATUS.PENDING] || 0,
      approved: byStatus[Announcement.STATUS.APPROVED] || 0,
      rejected: byStatus[Announcement.STATUS.REJECTED] || 0,
      archived: byStatus[Announcement.STATUS.ARCHIVED] || 0,
      quota
    };
  }

  // ==================================================================
  // 8. QUẢN TRỊ
  // ==================================================================

  async findAllForAdmin(filters = {}, access) {
    this.assertIsAdmin(access);

    const scope = {};
    if (this.statusOptions.includes(filters.status)) scope.status = filters.status;
    if (this.typeOptions.includes(filters.type)) scope.type = filters.type;
    if (this.channelOptions.includes(filters.channel)) scope.channel = filters.channel;
    if (filters.source === 'manual') scope.isAutomatic = false;
    if (filters.source === 'automatic') scope.isAutomatic = true;

    const { defaultPageSize } = await settingService.getAnnouncementSettings();
    const result = await announcementRepository.findAll(
      { page: filters.page, limit: filters.limit || defaultPageSize, search: filters.search, sort: filters.sort },
      scope
    );

    // Số người nhận / số đã đọc chỉ có ý nghĩa với thông báo ĐÃ phát hành.
    const rows = await Promise.all(result.rows.map(async (row) => {
      if (row.status !== Announcement.STATUS.PUBLISHED) return this.presentAnnouncement(row);
      const [recipientCount, readCount] = await Promise.all([
        announcementRepository.countRecipients(row.id),
        announcementRepository.countReadRecipients(row.id)
      ]);
      return this.presentAnnouncement(row, { recipientCount, readCount });
    }));

    return { count: result.count, rows };
  }

  /** Thẻ tóm tắt trang quản trị. Không biểu đồ - chỉ con số. */
  async getAdminSummary(access) {
    this.assertIsAdmin(access);
    const byStatus = await announcementRepository.countByStatus({});
    const total = Object.values(byStatus).reduce((sum, n) => sum + n, 0);
    return {
      total,
      pending: byStatus[Announcement.STATUS.PENDING] || 0,
      approved: byStatus[Announcement.STATUS.APPROVED] || 0,
      published: byStatus[Announcement.STATUS.PUBLISHED] || 0,
      rejected: byStatus[Announcement.STATUS.REJECTED] || 0,
      archived: byStatus[Announcement.STATUS.ARCHIVED] || 0
    };
  }

  // ==================================================================
  // 9. HẠN LƯU TRỮ, NHẮC ĐỌC & CẢNH BÁO GÓI
  //
  //     Chạy bám theo request có sẵn và tự giới hạn tần suất - KHÔNG có tiến
  //     trình nền, KHÔNG có hàng đợi, KHÔNG có bộ lập lịch email (đúng phạm vi
  //     sprint: Notification Queue / Email Scheduler thuộc sprint sau).
  // ==================================================================

  async runRetentionSweep(now = new Date(), { force = false } = {}) {
    const announcementSettings = await settingService.getAnnouncementSettings();
    const sweepIntervalMs = (announcementSettings.sweepIntervalMinutes || DEFAULT_SWEEP_INTERVAL_MINUTES) * 60 * 1000;
    if (!force && now.getTime() - lastSweepAt < sweepIntervalMs) {
      return { skipped: true };
    }
    lastSweepAt = now.getTime();

    try {
      const purged = await announcementRepository.purgeExpired(now);
      const reminded = await this.sendExpiryReminders(now, announcementSettings.reminderAfterDays);
      const warned = await this.sendSubscriptionWarnings(now, announcementSettings.subscriptionWarningDays);
      return { skipped: false, purged, reminded, warned };
    } catch (error) {
      logger.error(`[announcement] retention sweep failed: ${error.message}`);
      return { skipped: false, error: error.message };
    }
  }

  /**
   * Thông báo CHƯA ĐỌC đã 29 ngày -> nhắc đọc trước khi bị dọn.
   * Đánh dấu reminded_at nên mỗi người chỉ bị nhắc đúng một lần cho một thông báo.
   */
  async sendExpiryReminders(now = new Date(), reminderAfterDays = DEFAULT_REMINDER_AFTER_DAYS) {
    const threshold = new Date(now.getTime() - reminderAfterDays * 24 * 60 * 60 * 1000);
    const pending = await announcementRepository.findUnreadNeedingReminder(threshold);
    if (pending.length === 0) return 0;

    const remindedIds = [];
    for (const recipient of pending) {
      const announcement = recipient.announcement;
      if (!announcement) continue;

      const daysLeft = Math.max(
        1,
        Math.ceil((new Date(announcement.expires_at).getTime() - now.getTime()) / (24 * 60 * 60 * 1000))
      );
      await this.emit({
        type: Announcement.TYPES.SYSTEM,
        userId: recipient.user_id,
        sourceType: 'announcement',
        sourceId: announcement.id,
        dedupe: true,
        title: `Unread announcement expiring: ${announcement.title}`,
        content: `You still have not read "${announcement.title}". It will be removed in ${daysLeft} day(s). Open Profile > Announcement to read it before it expires.`
      });
      remindedIds.push(recipient.id);
    }

    await announcementRepository.markReminded(remindedIds, now);
    return remindedIds.length;
  }

  /** Gói còn hạn dưới 7 ngày -> một thông báo duy nhất cho mỗi subscription. */
  async sendSubscriptionWarnings(now = new Date(), subscriptionWarningDays = DEFAULT_SUBSCRIPTION_WARNING_DAYS) {
    const until = new Date(now.getTime() + subscriptionWarningDays * 24 * 60 * 60 * 1000);
    const rows = await announcementRepository.findSubscriptionsExpiringBetween(now, until);
    if (rows.length === 0) return 0;

    let sent = 0;
    for (const subscription of rows) {
      const days = Math.max(
        1,
        Math.ceil((new Date(subscription.end_date).getTime() - now.getTime()) / (24 * 60 * 60 * 1000))
      );
      const created = await this.emit({
        type: Announcement.TYPES.SYSTEM,
        userId: subscription.user_id,
        sourceType: 'subscription',
        sourceId: subscription.id,
        dedupe: true, // một subscription chỉ được cảnh báo một lần
        title: 'Your membership expires soon',
        content: `Your membership ends in ${days} day(s) on ${new Date(subscription.end_date).toDateString()}. Renew from Profile > Subscription to keep your benefits.`
      });
      if (created) sent += 1;
    }
    return sent;
  }
}

module.exports = new AnnouncementService();
