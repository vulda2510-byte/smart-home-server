'use strict';
const contestRepository = require('../repositories/contest.repository');
// Epic 1, Sprint B Phần 3.6: xoá / khôi phục / xoá vĩnh viễn đi qua nền tảng
// vòng đời dùng chung. Judging, winners và Hall of Fame KHÔNG đổi.
const lifecycleEngine = require('./lifecycleEngine.service');
const contestLifecycleAdapter = require('./contestLifecycle.adapter');
const { LifecycleContext, LifecyclePermission } = require('./lifecycleContext');
const recipeService = require('./recipe.service');
const settingService = require('./setting.service');
const dailyLimitService = require('./dailyLimit.service');
// ContestSubmission chỉ dùng để đọc hằng số STATUS (quy tắc "chỉ bài đã duyệt
// mới được trao giải"), không dùng để truy vấn - mọi truy vấn vẫn ở repository.
const { Contest, ContestSubmission , LifecycleEvent } = require('../models');

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * TẦNG NGHIỆP VỤ CHO CONTESTS.
 *
 * ------------------------------------------------------------------
 * TÁI SỬ DỤNG, KHÔNG VIẾT LẠI
 * ------------------------------------------------------------------
 * Giống hệt cách tip.service làm, ba thứ dưới đây được UỶ QUYỀN cho
 * recipeService - module Recipes là bản triển khai tham chiếu:
 *   1. resolveViewerAccess()   - cấp thành viên của người xem (quyền là của
 *                                NGƯỜI DÙNG, không của từng module).
 *   2. getCategories() /
 *      assertCategoriesExist() - bảng `categories` dùng chung cho cả 3 module.
 *   3. slugify()               - thuần xử lý chuỗi.
 *
 * ------------------------------------------------------------------
 * MA TRẬN QUYỀN (theo đề bài)
 * ------------------------------------------------------------------
 *   Guest / Free   : CHỈ XEM cuộc thi đã xuất bản.
 *   Premium        : xem + tạo + sửa/xoá CUỘC THI CỦA CHÍNH MÌNH + nháp/xuất bản.
 *   VIP            : giống Premium (suy ra từ giá gói > 0, không có nhánh if riêng).
 *   Admin          : toàn quyền với mọi cuộc thi.
 *   Bản nháp       : chỉ tác giả và admin nhìn thấy.
 *
 * Contests KHÔNG có nội dung thu phí: mọi cuộc thi đã xuất bản đều xem được,
 * chỉ việc TẠO mới yêu cầu gói trả phí (giống Tips).
 */
class ContestService {
  // ------------------------------------------------------------------
  // 1. QUYỀN XEM
  // ------------------------------------------------------------------
  async resolveViewerAccess(dbUser) {
    return recipeService.resolveViewerAccess(dbUser);
  }

  get publishStatusOptions() {
    return Object.values(Contest.PUBLISH_STATUS);
  }

  get statusOptions() {
    return Object.values(Contest.STATUS);
  }

  get typeOptions() {
    return Contest.TYPES;
  }

  get scaleOptions() {
    return Contest.SCALES;
  }

  get sortOptions() {
    return ['newest', 'oldest', 'closing_soon', 'recently_updated'];
  }

  async getCategories() {
    return recipeService.getCategories();
  }

  /**
   * Phạm vi truy vấn bắt buộc, suy ra từ quyền người xem.
   * Chốt chặn server-side: ?publish_status=draft từ client bị bỏ qua nếu người
   * xem không phải admin.
   */
  buildScope(access, filters = {}) {
    const scope = {};

    if (access && access.isAdmin) {
      // Admin xem được mọi trạng thái; chỉ lọc khi admin chủ động chọn.
      if (filters.publish_status) scope.publishStatus = filters.publish_status;
    } else if (access && access.userId) {
      // Thành viên: bài đã xuất bản + bản nháp của chính mình.
      scope.publishedOrOwnedBy = access.userId;
    } else {
      // Khách: chỉ bài đã xuất bản.
      scope.publishStatus = Contest.PUBLISH_STATUS.PUBLISHED;
    }

    // Bộ lọc người dùng chọn - chỉ được thu hẹp thêm, không nới quyền.
    if (filters.status) scope.status = filters.status;
    if (filters.type) scope.type = filters.type;
    if (filters.scale) scope.scale = filters.scale;
    if (filters.is_featured !== undefined && filters.is_featured !== '') {
      scope.isFeatured = filters.is_featured === true || filters.is_featured === 'true';
    }

    return scope;
  }

  // ------------------------------------------------------------------
  // 2. DANH SÁCH & TÌM KIẾM
  // ------------------------------------------------------------------
  async findAllForViewer(filters = {}, access) {
    const scope = this.buildScope(access, filters);
    const contestSettings = await settingService.getContestSettings();

    const result = await contestRepository.findAll(
      {
        page: filters.page,
        limit: filters.limit || contestSettings.defaultPageSize,
        search: filters.search,
        category: filters.category,
        sort: filters.sort
      },
      scope
    );

    return {
      count: result.count,
      rows: await Promise.all(result.rows.map(row => this.presentCard(row, access, contestSettings)))
    };
  }

  // maxLength mac dinh 180 khop voi contest.excerpt_length trong Control
  // Center - cung mot key voi contestSubmission.service (truoc Sprint 9 Part
  // 3, hai noi tu giu mot hang so 180 rieng).
  buildPreview(text, maxLength = 180) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    return clean.length > maxLength
      ? `${clean.slice(0, maxLength).trimEnd()}…`
      : clean;
  }

  // Số ngày còn lại tới hạn chót - dùng cho nhãn "Closing soon" trên thẻ.
  daysRemaining(endDate) {
    if (!endDate) return null;
    const end = new Date(endDate);
    if (Number.isNaN(end.getTime())) return null;
    return Math.ceil((end.getTime() - Date.now()) / 86400000);
  }

  // Dữ liệu một thẻ Contest ngoài danh sách. `contestSettings` do nơi gọi
  // truyền xuống (đã fetch sẵn) - nếu không có thì tự đọc từ Control Center
  // (settingService có cache riêng).
  async presentCard(contest, access, contestSettings) {
    const settings = contestSettings || await settingService.getContestSettings();
    const plain = typeof contest.toJSON === 'function' ? contest.toJSON() : contest;
    const isOwner = !!(access && access.userId) && plain.author_id === access.userId;
    const days = this.daysRemaining(plain.end_date);

    return {
      id: plain.id,
      title: plain.title,
      slug: plain.slug,
      description: this.buildPreview(plain.description, settings.excerptLength),
      thumbnail_url: plain.thumbnail_url,
      type: plain.type,
      scale: plain.scale,
      status: plain.status,
      publish_status: plain.publish_status,
      is_featured: !!plain.is_featured,
      start_date: plain.start_date,
      end_date: plain.end_date,
      location: plain.location,
      categories: plain.categories || [],
      author: plain.author || null,
      created_at: plain.created_at,
      updated_at: plain.updated_at,
      view_count: plain.view_count || 0,
      is_banned: !!plain.is_banned,
      ban_reason: plain.ban_reason || null,
      daysRemaining: days,
      // Cờ cho View: sắp đóng = còn <= 7 ngày và chưa quá hạn.
      isClosingSoon: days !== null && days >= 0 && days <= 7,
      isDraft: plain.publish_status === Contest.PUBLISH_STATUS.DRAFT,
      isOwner,
      canManage: isOwner || !!(access && access.isAdmin)
    };
  }

  // ------------------------------------------------------------------
  // 3. CHI TIẾT
  // ------------------------------------------------------------------
  /**
   * BA trạng thái, và mọi nơi đọc kết quả PHẢI xử lý đủ cả ba:
   *
   *   not_found - không tồn tại, hoặc là bản nháp của người khác. Không tiết lộ
   *               gì thêm.
   *   blocked   - cuộc thi CÓ THẬT nhưng đã bị quản trị viên khoá. Trả về đúng
   *               lý do khoá và KHÔNG trả bất kỳ dữ liệu nào khác.
   *   ok        - xem bình thường.
   *
   * KHOÁ LÀ FAIL-CLOSED VÀ KHÔNG CÓ NGOẠI LỆ CHO TÁC GIẢ.
   * Trước đây tác giả (và chỉ tác giả) vẫn mở được cuộc thi bị khoá của mình,
   * nghĩa là hình phạt của quản trị viên không có tác dụng với đúng người cần
   * bị chặn. Nay chỉ admin còn xem được, để họ kiểm duyệt / xử lý tiếp.
   *
   * Bản nháp vẫn giữ ngoại lệ cho tác giả: đó là trạng thái BIÊN TẬP của chính
   * họ, không phải hình phạt.
   */
  applyDetailPolicy(contest, access) {
    if (!contest) return { state: 'not_found' };

    const isOwner = !!(access && access.userId) && contest.author_id === access.userId;
    const isAdmin = !!(access && access.isAdmin);

    // Bản nháp không lộ ra ngoài: coi như không tồn tại, để thông báo lỗi không
    // tiết lộ rằng cuộc thi có tồn tại.
    if (contest.publish_status !== Contest.PUBLISH_STATUS.PUBLISHED && !isOwner && !isAdmin) {
      return { state: 'not_found' };
    }

    // Cuộc thi bị khoá: CHỈ admin đi tiếp. Khách, thành viên và cả tác giả đều
    // nhận trạng thái 'blocked' - trang chặn nói rõ bài đã bị gỡ và vì sao.
    if (contest.is_banned && !isAdmin) {
      return {
        state: 'blocked',
        banReason: contest.ban_reason || null,
        isOwner,
        canManage: false
      };
    }

    return { state: 'ok', contest, isOwner, canManage: isOwner || isAdmin };
  }

  async findByIdForViewer(idOrSlug, access) {
    const contest = await contestRepository.findById(idOrSlug);
    return this.applyDetailPolicy(contest, access);
  }

  // ------------------------------------------------------------------
  // 4. CRUD - quyền đăng bài & quyền sở hữu
  // ------------------------------------------------------------------
  async buildUniqueSlug(desiredSlug, title, currentId = null) {
    const base = recipeService.slugify(desiredSlug || title) || 'contest';
    let candidate = base;
    let counter = 2;

    // eslint-disable-next-line no-constant-condition
    while (true) {
      const existing = await contestRepository.findIdBySlug(candidate);
      if (!existing || (currentId && existing.id === currentId)) return candidate;
      candidate = `${base}-${counter++}`;
    }
  }

  /**
   * Lọc payload trước khi ghi DB.
   * - author_id / id : không bao giờ nhận từ client
   * - is_featured / is_banned / ban_reason : chỉ admin
   */
  sanitizeWritePayload(data = {}, access) {
    const allowed = [
      'title', 'slug', 'description', 'type', 'scale', 'status',
      'start_date', 'end_date', 'location', 'rules', 'prize_details',
      'thumbnail_url', 'publish_status'
    ];
    const payload = {};
    for (const key of allowed) {
      if (data[key] !== undefined) payload[key] = data[key];
    }

    // "Không có ảnh" luôn là NULL, không phải chuỗi rỗng (cùng quy ước với Tips).
    if (payload.thumbnail_url !== undefined) {
      const url = String(payload.thumbnail_url).trim();
      payload.thumbnail_url = url === '' ? null : url;
    }

    // Ngày để trống phải là NULL, nếu không MySQL nhận '' và báo lỗi kiểu dữ liệu.
    ['start_date', 'end_date'].forEach(key => {
      if (payload[key] !== undefined && String(payload[key]).trim() === '') {
        payload[key] = null;
      }
    });

    if (access && access.isAdmin && data.is_featured !== undefined) {
      payload.is_featured = data.is_featured === true || data.is_featured === 'true';
    }

    return payload;
  }

  /**
   * Chốt chặn quyền TẠO CUỘC THI.
   * Guest -> 401; Free Member -> 403 kèm lời mời nâng cấp.
   */
  assertCanAuthor(access) {
    if (!access || !access.isAuthenticated) {
      throw httpError('You must be signed in to manage contests.', 401);
    }
    if (!access.canAuthor) {
      throw httpError(
        'Hosting contests is a members-only feature. Upgrade your plan to create, edit and delete contests.',
        403
      );
    }
  }

  /**
   * Quy mô cuộc thi theo cấp thành viên - QUY TẮC CÓ SẴN của module, giữ nguyên:
   * chỉ VIP (gói đắt hơn gói trả phí rẻ nhất) và Admin mới mở được contest lớn.
   */
  async assertScaleAllowed(scale, access) {
    if (!scale || scale === 'small') return;
    if (access.isAdmin) return;

    const ladder = await recipeService.getPlanLadder();
    const cheapestPaid = recipeService.cheapestPaidTier(ladder);
    const topTier = ladder[ladder.length - 1];

    // Gói trả phí thấp nhất chỉ được mở cuộc thi quy mô nhỏ.
    if (cheapestPaid && topTier && topTier.price > cheapestPaid.price
        && access.planPrice < topTier.price) {
      throw httpError(
        `Only ${topTier.name} members can host ${scale} contests. Your plan can host small contests.`,
        403
      );
    }
  }

  async getOwnedContest(idOrSlug, access) {
    this.assertCanAuthor(access);

    const existing = await contestRepository.findById(idOrSlug);
    if (!existing) throw httpError('Contest not found', 404);

    const isOwner = !!access.userId && existing.author_id === access.userId;
    if (!isOwner && !access.isAdmin) {
      throw httpError('You can only manage your own contests.', 403);
    }
    return existing;
  }

  normalizeCategories(data = {}) {
    if (data.categories === undefined && data.category_ids === undefined) return undefined;

    const raw = data.categories !== undefined ? data.categories : data.category_ids;
    const list = Array.isArray(raw) ? raw : [raw];
    return [...new Set(
      list.map(c => String(typeof c === 'object' && c !== null ? c.id : c).trim()).filter(Boolean)
    )];
  }

  async writeChildren(contestId, categories, transaction) {
    if (categories === undefined) return;
    await recipeService.assertCategoriesExist(categories, transaction);
    await contestRepository.replaceCategories(contestId, categories, transaction);
  }

  // Ngày kết thúc không được trước ngày bắt đầu.
  assertDateRange(payload, existing = {}) {
    const start = payload.start_date !== undefined ? payload.start_date : existing.start_date;
    const end = payload.end_date !== undefined ? payload.end_date : existing.end_date;
    if (!start || !end) return;
    if (new Date(end).getTime() < new Date(start).getTime()) {
      throw httpError('The end date cannot be before the start date.', 400);
    }
  }

  async create(data, access, dailyLimitMeta = null) {
    this.assertCanAuthor(access);

    const payload = this.sanitizeWritePayload(data, access);
    await this.assertScaleAllowed(payload.scale, access);
    this.assertDateRange(payload);

    payload.author_id = access.userId; // luôn lấy từ phiên đăng nhập
    payload.slug = await this.buildUniqueSlug(data.slug, payload.title);
    const categories = this.normalizeCategories(data);

    const createdId = await contestRepository.runInTransaction(async (t) => {
      const created = await contestRepository.create(payload, t);
      await this.writeChildren(created.id, categories, t);
      return created.id;
    });

    // Hạn mức tạo cuộc thi mỗi ngày - cơ chế có sẵn, giữ nguyên.
    if (dailyLimitMeta) {
      await dailyLimitService.increment(
        access.userId, 'contest_create', dailyLimitMeta.todayDate, dailyLimitMeta.record
      );
    }

    return contestRepository.findById(createdId);
  }

  /**
   * THÔNG BÁO TỰ ĐỘNG khi ADMIN duyệt / gỡ cuộc thi của NGƯỜI KHÁC (Sprint 6).
   * Cùng hàm dùng chung với Recipe và Tip (notifyContentReviewed), nên ba module
   * không có ba đoạn logic thông báo khác nhau.
   */
  async announcePublishChange(existing, payload) {
    if (payload.publish_status === undefined
        || payload.publish_status === existing.publish_status) return;

    const announcementService = require('./announcement.service');
    await announcementService.notifyContentReviewed({
      module: 'contest',
      approved: payload.publish_status === Contest.PUBLISH_STATUS.PUBLISHED,
      title: existing.title,
      ownerId: existing.author_id,
      sourceType: 'contest',
      sourceId: existing.id
    });
  }

  async update(idOrSlug, data, access) {
    const existing = await this.getOwnedContest(idOrSlug, access);
    const payload = this.sanitizeWritePayload(data, access);

    if (payload.scale !== undefined) {
      await this.assertScaleAllowed(payload.scale, access);
    }
    this.assertDateRange(payload, existing);

    if (data.slug !== undefined || (payload.title && payload.title !== existing.title)) {
      payload.slug = await this.buildUniqueSlug(
        data.slug || payload.title || existing.title,
        payload.title || existing.title,
        existing.id
      );
    }

    const categories = this.normalizeCategories(data);

    await contestRepository.runInTransaction(async (t) => {
      if (Object.keys(payload).length > 0) {
        await contestRepository.update(existing.id, payload, t);
      }
      await this.writeChildren(existing.id, categories, t);
    });

    // Sau khi ghi thành công mới báo - không báo cho một thay đổi chưa lưu được.
    if (access && access.isAdmin && existing.author_id !== access.userId) {
      await this.announcePublishChange(existing, payload);
    }

    return contestRepository.findById(existing.id);
  }

  // ==================================================================
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.6)
  // ==================================================================

  /**
   * Dịch quyền SẴN CÓ sang kết quả engine đọc được.
   *
   * KHÔNG thiết kế lại phân quyền: đúng chuỗi kiểm tra của getOwnedContest,
   * giữ NGUYÊN thứ tự và NGUYÊN câu chữ, chỉ khác ở chỗ trả về quyết định thay
   * vì ném lỗi - engine cần một kết quả để ghi vào nhật ký.
   */
  async lifecyclePermission(idOrSlug, access) {
    this.assertCanAuthor(access);

    /**
     * Tra cứu HAI BƯỚC, và thứ tự có lý do.
     *
     * findById giải được cả id lẫn slug nhưng là truy vấn paranoid, nên nó
     * KHÔNG thấy cuộc thi đang nằm trong Thùng rác - mà khôi phục và xoá vĩnh
     * viễn thì chỉ làm việc với đúng những dòng đó. Thiếu bước lùi này, mọi
     * lời gọi restore/purge đều trả 404.
     */
    const existing = (await contestRepository.findById(idOrSlug))
      || (await contestRepository.findByIdIncludingDeleted(idOrSlug));
    if (!existing) throw httpError('Contest not found', 404);

    const isOwner = !!access.userId && existing.author_id === access.userId;
    if (!isOwner && !access.isAdmin) {
      return {
        permission: LifecyclePermission.deny(
          'You can only manage your own contests.',
          LifecycleEvent.ACTOR_ROLES.OWNER,
          access.userId || null
        ),
        id: existing.id
      };
    }

    return {
      permission: new LifecyclePermission({
        actorId: access.userId || null,
        actorRole: access.isAdmin
          ? LifecycleEvent.ACTOR_ROLES.ADMIN
          : LifecycleEvent.ACTOR_ROLES.OWNER,
        allowed: true
      }),
      id: existing.id
    };
  }

  async lifecycleContext(idOrSlug, access, extra = {}) {
    const { permission, id } = await this.lifecyclePermission(idOrSlug, access);
    return {
      context: new LifecycleContext({
        permission,
        adapter: contestLifecycleAdapter,
        strategy: contestLifecycleAdapter.strategy,
        source: access && access.isAdmin
          ? LifecycleEvent.SOURCES.ADMIN
          : LifecycleEvent.SOURCES.USER,
        ...extra
      }),
      id
    };
  }

  /**
   * Xoá = CHUYỂN VÀO THÙNG RÁC.
   *
   * KHÁC HÀNH VI CŨ MỘT ĐIỂM, CÓ CHỦ Ý: deleteWithChildren trước đây xoá THẬT
   * các dòng `contest_categories` (bảng nối không có deleted_at) rồi mới xoá
   * mềm cuộc thi - nghĩa là khôi phục sẽ mất sạch danh mục. Nay không bảng con
   * nào bị đụng tới, kể cả bài dự thi và bảng vàng.
   */
  async delete(idOrSlug, access, options = {}) {
    const { context, id } = await this.lifecycleContext(idOrSlug, access, options);

    await lifecycleEngine.transition({
      entityType: 'contest',
      entityId: id,
      event: LifecycleEvent.EVENTS.DELETE_APPROVED,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.DELETE_APPROVED
    }, context);

    await lifecycleEngine.transition({
      entityType: 'contest',
      entityId: id,
      event: LifecycleEvent.EVENTS.MOVED_TO_TRASH,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.TRASH
    }, context);

    return true;
  }

  /** Khôi phục từ Thùng rác - bài dự thi, bảng vàng và danh mục còn nguyên. */
  async restore(idOrSlug, access, options = {}) {
    const { context, id } = await this.lifecycleContext(idOrSlug, access, options);
    await lifecycleEngine.transition({
      entityType: 'contest',
      entityId: id,
      event: LifecycleEvent.EVENTS.RESTORED,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.ACTIVE
    }, context);
    return { id, restored: true };
  }

  /** Xoá VĨNH VIỄN - adapter chặn khi còn bảng vàng, bài dự thi, hoặc đang diễn ra. */
  async purge(idOrSlug, access, options = {}) {
    const { context, id } = await this.lifecycleContext(idOrSlug, access, options);
    await lifecycleEngine.transition({
      entityType: 'contest',
      entityId: id,
      event: LifecycleEvent.EVENTS.PURGED,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.PURGED
    }, context);
    return { id, purged: true };
  }

  /** Nhật ký vòng đời của MỘT cuộc thi. */
  async getLifecycleTimeline(idOrSlug, access) {
    const { permission, id } = await this.lifecyclePermission(idOrSlug, access);
    if (!permission.allowed) throw httpError(permission.reason, 403);

    const events = await lifecycleEngine.getTimeline('contest', id);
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

  // ------------------------------------------------------------------
  // 5. DỮ LIỆU CHO FORM / PROFILE / QUẢN TRỊ
  // ------------------------------------------------------------------
  async getEditableContest(idOrSlug, access) {
    return this.getOwnedContest(idOrSlug, access);
  }

  async findMineForProfile(userId, access) {
    if (!userId) return [];
    const rows = await contestRepository.findByAuthor(userId);
    return Promise.all(rows.map(row => this.presentCard(row, access)));
  }

  // ------------------------------------------------------------------
  // 5b. CONTEST USER CENTER (Sprint 3)
  //
  //     Mọi hàm dưới đây CHỈ làm việc trên cuộc thi CỦA MỘT NGƯỜI. Không hàm
  //     nào đếm số liệu toàn site - đó là việc của trang quản trị.
  // ------------------------------------------------------------------

  /**
   * Gộp ba bảng số liệu thô (bài dự thi theo trạng thái / số người dự thi /
   * số giải đã trao) thành một map tra cứu theo contest_id.
   *
   * Tách riêng vì cả "My Contests", "Overview" và "Statistics" đều cần đúng bộ
   * số này - viết một lần, ba trang dùng chung.
   */
  async buildEntryStats(contestIds) {
    const empty = () => ({
      entries: 0, approved: 0, pending: 0, rejected: 0, participants: 0, winners: 0
    });

    if (!contestIds || contestIds.length === 0) return {};

    const [byStatus, participants, winners] = await Promise.all([
      contestRepository.aggregateSubmissionsByContest(contestIds),
      contestRepository.countParticipantsByContest(contestIds),
      contestRepository.countWinnersByContest(contestIds)
    ]);

    const map = {};
    contestIds.forEach(id => { map[id] = empty(); });

    byStatus.forEach(row => {
      const bucket = map[row.contest_id];
      if (!bucket) return;
      const total = Number(row.total) || 0;
      bucket.entries += total;
      // Trạng thái nào không nằm trong ba nhóm đã biết thì vẫn được tính vào
      // tổng, chỉ là không có ô riêng - tránh làm lệch con số tổng.
      if (Object.prototype.hasOwnProperty.call(bucket, row.status)) {
        bucket[row.status] = total;
      }
    });

    participants.forEach(row => {
      if (map[row.contest_id]) map[row.contest_id].participants = Number(row.participants) || 0;
    });

    winners.forEach(row => {
      if (map[row.contest_id]) map[row.contest_id].winners = Number(row.winners) || 0;
    });

    return map;
  }

  /** Profile > Contest Center > My Contests: thẻ cuộc thi kèm số liệu. */
  async findMineWithStats(userId, access) {
    if (!userId) return [];

    const rows = await contestRepository.findByAuthor(userId);
    const stats = await this.buildEntryStats(rows.map(r => r.id));

    return Promise.all(rows.map(async row => {
      const card = await this.presentCard(row, access);
      const s = stats[row.id] || {};
      return {
        ...card,
        entryCount: s.entries || 0,
        participantCount: s.participants || 0,
        approvedCount: s.approved || 0,
        pendingCount: s.pending || 0,
        rejectedCount: s.rejected || 0,
        winnerCount: s.winners || 0,
        hasWinner: (s.winners || 0) > 0,
        winnerStatus: this.winnerStatusOf(s.winners || 0)
      };
    }));
  }

  /**
   * Profile > Contest Center > Overview.
   * Chỉ tổng hợp cuộc thi DO NGƯỜI NÀY TỔ CHỨC + số lần chính họ đoạt giải.
   * Phần "bài dự thi tôi đã nộp" do contestSubmissionService cung cấp và
   * profileService ghép lại - mỗi module chỉ đếm dữ liệu của chính nó.
   */
  async getOwnerOverview(userId, access) {
    const contests = await this.findMineWithStats(userId, access);
    const wins = await contestRepository.countWinsByUser(userId);

    const count = predicate => contests.filter(predicate).length;

    return {
      total: contests.length,
      // Trạng thái biên tập.
      published: count(c => !c.isDraft && !c.is_banned),
      draft: count(c => c.isDraft),
      // Cuộc thi bị quản trị viên khoá = bị từ chối hiển thị công khai.
      // Contests KHÔNG có trạng thái "chờ duyệt" riêng, xem chú thích ở view.
      locked: count(c => c.is_banned),
      // Giai đoạn cuộc thi.
      upcoming: count(c => c.status === Contest.STATUS.UPCOMING),
      active: count(c => c.status === Contest.STATUS.ONGOING),
      closed: count(c => c.status === Contest.STATUS.CLOSED),
      // Bài dự thi NHẬN ĐƯỢC trên các cuộc thi của người này.
      entriesReceived: contests.reduce((sum, c) => sum + c.entryCount, 0),
      pendingReview: contests.reduce((sum, c) => sum + c.pendingCount, 0),
      totalViews: contests.reduce((sum, c) => sum + (c.view_count || 0), 0),
      wins
    };
  }

  /**
   * Profile > Contest Statistics (một cuộc thi).
   * getOwnedContest đã chặn sẵn: chỉ tác giả hoặc admin đi qua được, người khác
   * nhận 403/404 y như trang Sửa.
   */
  async getContestStatistics(idOrSlug, access) {
    const contest = await this.getOwnedContest(idOrSlug, access);
    const stats = await this.buildEntryStats([contest.id]);
    const s = stats[contest.id] || {};

    return {
      contest: await this.presentCard(contest, access),
      stats: {
        views: contest.view_count || 0,
        entries: s.entries || 0,
        participants: s.participants || 0,
        approved: s.approved || 0,
        pending: s.pending || 0,
        rejected: s.rejected || 0,
        winners: s.winners || 0,
        hasWinner: (s.winners || 0) > 0,
        winnerStatus: this.winnerStatusOf(s.winners || 0)
      }
    };
  }

  // ------------------------------------------------------------------
  // 5c. QUẢN TRỊ CUỘC THI (Sprint 4)
  //
  //     Mọi hàm dưới đây bắt buộc access.isAdmin. Chúng KHÔNG tự viết lại quy
  //     tắc ghi dữ liệu: publish/feature đi qua chính update(), xoá đi qua
  //     chính delete() - hai hàm mà chủ cuộc thi cũng đang dùng.
  // ------------------------------------------------------------------

  assertIsAdmin(access) {
    if (!access || !access.isAdmin) {
      throw httpError('Administrator access is required.', 403);
    }
  }

  /**
   * Phạm vi truy vấn của trang quản trị.
   *
   * Khác buildScope() công khai ở đúng hai điểm: admin thấy mọi trạng thái xuất
   * bản, và admin thấy cả cuộc thi đã bị khoá (includeBanned). Phần còn lại
   * dùng chung repository.findAll nên bộ lọc / sắp xếp / phân trang không có
   * nhánh code thứ hai.
   */
  buildAdminScope(filters = {}) {
    const scope = { includeBanned: true };

    if (filters.publish_status) scope.publishStatus = filters.publish_status;
    if (filters.status) scope.status = filters.status;
    if (filters.type) scope.type = filters.type;
    if (filters.scale) scope.scale = filters.scale;

    if (filters.is_featured !== undefined && filters.is_featured !== '') {
      scope.isFeatured = filters.is_featured === true || filters.is_featured === 'true';
    }
    if (filters.is_banned !== undefined && filters.is_banned !== '') {
      scope.isBanned = filters.is_banned === true || filters.is_banned === 'true';
    }
    if (filters.owner) scope.ownerSearch = String(filters.owner).trim();

    return scope;
  }

  async findAllForAdmin(filters = {}, access) {
    this.assertIsAdmin(access);

    const contestSettings = await settingService.getContestSettings();
    const result = await contestRepository.findAll(
      {
        page: filters.page,
        limit: filters.limit || contestSettings.defaultPageSize,
        search: filters.search,
        category: filters.category,
        sort: filters.sort
      },
      this.buildAdminScope(filters)
    );

    // Số bài dự thi / số người dự thi cho đúng trang đang xem - dùng lại
    // buildEntryStats của Sprint 3, không viết truy vấn đếm thứ hai.
    const stats = await this.buildEntryStats(result.rows.map(r => r.id));

    return {
      count: result.count,
      rows: await Promise.all(result.rows.map(async row => {
        const card = await this.presentCard(row, access, contestSettings);
        const s = stats[row.id] || {};
        return {
          ...card,
          entryCount: s.entries || 0,
          participantCount: s.participants || 0,
          pendingCount: s.pending || 0,
          winnerCount: s.winners || 0
        };
      }))
    };
  }

  /** Thẻ tóm tắt đầu trang Contest Management. */
  async getAdminSummary(access) {
    this.assertIsAdmin(access);

    const raw = await contestRepository.summarizeForAdmin();
    const pick = (rows, field, value) => {
      const hit = rows.find(r => r[field] === value);
      return hit ? Number(hit.total) || 0 : 0;
    };

    return {
      total: raw.total,
      published: pick(raw.byPublish, 'publish_status', Contest.PUBLISH_STATUS.PUBLISHED),
      draft: pick(raw.byPublish, 'publish_status', Contest.PUBLISH_STATUS.DRAFT),
      upcoming: pick(raw.byStatus, 'status', Contest.STATUS.UPCOMING),
      running: pick(raw.byStatus, 'status', Contest.STATUS.ONGOING),
      closed: pick(raw.byStatus, 'status', Contest.STATUS.CLOSED),
      banned: raw.banned,
      featured: raw.featured
    };
  }

  /**
   * Trang chi tiết phía quản trị.
   * Dùng lại buildEntryStats (Sprint 3) cho phần số liệu - KHÔNG có bộ đếm
   * riêng cho admin. Danh sách bài dự thi do contestSubmissionService cung cấp
   * và controller ghép lại, để hai service không phải require lẫn nhau.
   */
  async getAdminContestDetail(idOrSlug, access) {
    this.assertIsAdmin(access);

    const contest = await contestRepository.findById(idOrSlug);
    if (!contest) throw httpError('Contest not found', 404);

    const stats = await this.buildEntryStats([contest.id]);
    const s = stats[contest.id] || {};

    return {
      contest: await this.presentCard(contest, access),
      owner: contest.author ? contest.author.toJSON() : null,
      stats: {
        views: contest.view_count || 0,
        entries: s.entries || 0,
        participants: s.participants || 0,
        approved: s.approved || 0,
        pending: s.pending || 0,
        rejected: s.rejected || 0,
        winners: s.winners || 0,
        hasWinner: (s.winners || 0) > 0,
        winnerStatus: this.winnerStatusOf(s.winners || 0)
      }
    };
  }

  /**
   * Khoá / mở khoá TƯỜNG MINH.
   * Dùng cho cả nút đơn lẫn thao tác hàng loạt; toggleBanContest() cũ vẫn giữ
   * nguyên cho endpoint đã phát hành.
   */
  async setBanState(id, banned, banReason, access) {
    this.assertIsAdmin(access);

    const contest = await contestRepository.setBanState(id, banned, banReason);
    if (!contest) throw httpError('Contest not found', 404);
    return contest;
  }

  // Các thao tác hàng loạt được phép - đúng năm mục theo đề bài, không hơn.
  get bulkActions() {
    return ['publish', 'unpublish', 'feature', 'ban', 'delete'];
  }

  /**
   * Thao tác hàng loạt.
   *
   * Mỗi phần tử đi qua ĐÚNG hàm đơn lẻ đang có (update / delete / setBanState),
   * nên quy tắc quyền và quy tắc ghi dữ liệu chỉ tồn tại ở một chỗ. Một cuộc
   * thi lỗi không làm hỏng cả lô: kết quả trả về đếm riêng thành công / thất bại.
   */
  async bulkAdminAction(action, ids, options = {}, access) {
    this.assertIsAdmin(access);

    if (!this.bulkActions.includes(action)) {
      throw httpError(`Action must be one of: ${this.bulkActions.join(', ')}`, 400);
    }

    const list = [...new Set((Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean))];
    if (list.length === 0) throw httpError('Select at least one contest.', 400);

    const result = { requested: list.length, succeeded: 0, failed: [] };

    for (const id of list) {
      try {
        switch (action) {
          case 'publish':
            await this.update(id, { publish_status: Contest.PUBLISH_STATUS.PUBLISHED }, access);
            break;
          case 'unpublish':
            await this.update(id, { publish_status: Contest.PUBLISH_STATUS.DRAFT }, access);
            break;
          case 'feature':
            await this.update(id, { is_featured: true }, access);
            break;
          case 'ban':
            await this.setBanState(id, true, options.reason || null, access);
            break;
          case 'delete':
            await this.delete(id, access);
            break;
        }
        result.succeeded += 1;
      } catch (error) {
        result.failed.push({ id, message: error.message });
      }
    }

    return result;
  }

  // ------------------------------------------------------------------
  // 5d. CHẤM GIẢI & TRAO GIẢI (Sprint 5)
  //
  //     TOÀN BỘ quy tắc nằm ở tầng này - repository chỉ tra cứu và ghi.
  //     Bảng dùng lại là contest_winners có sẵn, không có bảng chấm giải mới.
  // ------------------------------------------------------------------

  /** Ba hạng giải hợp lệ. Suy ra từ đề bài, không có cột nào trong DB giới hạn. */
  get winnerRanks() {
    return [1, 2, 3];
  }

  rankLabel(rank) {
    return { 1: 'Champion', 2: 'Runner-up', 3: 'Third place' }[Number(rank)] || `Rank ${rank}`;
  }

  /**
   * Trạng thái trao giải của một cuộc thi.
   *   none     - chưa chốt giải nào
   *   partial  - đã chốt nhưng chưa đủ ba hạng
   *   complete - đủ cả ba hạng
   */
  winnerStatusOf(count) {
    if (!count) return 'none';
    return count >= this.winnerRanks.length ? 'complete' : 'partial';
  }

  /**
   * Cuộc thi có được phép chấm giải không (Task 2).
   *
   * CHỈ khi: đã xuất bản + đã đóng + chưa bị xoá mềm.
   * Bản nháp / sắp diễn ra / đang diễn ra đều bị chặn với thông báo nói rõ lý do.
   * (findById dùng model paranoid nên cuộc thi đã xoá mềm tự trả về null.)
   */
  async assertContestJudgeable(idOrSlug) {
    const contest = await contestRepository.findById(idOrSlug);
    if (!contest) throw httpError('Contest not found', 404);

    if (contest.publish_status !== Contest.PUBLISH_STATUS.PUBLISHED) {
      throw httpError('Only a published contest can be judged.', 400);
    }
    if (contest.status !== Contest.STATUS.CLOSED) {
      throw httpError(
        `Judging opens once the contest is closed. This contest is still ${contest.status}.`,
        400
      );
    }
    return contest;
  }

  assertRankValid(rank) {
    const parsed = Number(rank);
    if (!this.winnerRanks.includes(parsed)) {
      throw httpError(`Rank must be one of: ${this.winnerRanks.join(', ')}`, 400);
    }
    return parsed;
  }

  /**
   * Bài dự thi đủ điều kiện nhận giải (Task 7).
   * Kiểm tra theo đúng thứ tự để thông báo lỗi chỉ ra được nguyên nhân thật:
   * không tồn tại / không thuộc cuộc thi này / chưa được duyệt.
   */
  async assertSubmissionAwardable(contestId, submissionId, transaction = null) {
    if (!submissionId) throw httpError('Select a submission to award.', 400);

    const submission = await contestRepository.findSubmissionForContest(
      contestId, submissionId, transaction
    );
    // Một truy vấn trả về null có thể nghĩa là "không có" HOẶC "thuộc cuộc thi
    // khác"; phân biệt bằng một lần tra cứu nữa để báo đúng lỗi.
    if (!submission) {
      const anywhere = await contestRepository.findSubmissionById(submissionId);
      if (!anywhere) throw httpError('Submission not found', 404);
      throw httpError('That submission belongs to a different contest.', 400);
    }

    if (submission.status !== ContestSubmission.STATUS.APPROVED) {
      throw httpError(
        `Only approved submissions can win. This entry is ${submission.status}.`,
        400
      );
    }

    return submission;
  }

  /**
   * Chốt / thay giải cho MỘT hạng.
   *
   * Hạng đó đã có người -> CẬP NHẬT chính dòng ấy (thay sạch, không để lại bản
   * ghi cũ). Bài dự thi đang giữ hạng khác -> từ chối, vì một bài không được
   * chiếm hai hạng.
   *
   * user_id LUÔN lấy từ bài dự thi, không bao giờ nhận từ client.
   */
  async setWinner(idOrSlug, data = {}, access) {
    this.assertIsAdmin(access);

    const contest = await this.assertContestJudgeable(idOrSlug);
    const rank = this.assertRankValid(data.rank);
    // Tính TRƯỚC transaction: payload bên trong runInTransaction() chỉ tồn tại
    // trong phạm vi callback đó, còn .then() phía dưới (dựng nội dung thông
    // báo) chạy ở một closure khác - cần biến này ở NGOÀI để dùng lại được.
    const prizeValue = data.prize !== undefined && String(data.prize).trim() !== ''
      ? String(data.prize).trim()
      : null;

    return contestRepository.runInTransaction(async (t) => {
      const submission = await this.assertSubmissionAwardable(
        contest.id, data.submission_id, t
      );

      // Một bài chỉ được giữ đúng một hạng trong cùng cuộc thi.
      const heldElsewhere = await contestRepository.findWinnerByContestAndSubmission(
        contest.id, submission.id, t
      );
      if (heldElsewhere && Number(heldElsewhere.rank) !== rank) {
        throw httpError(
          `That submission already holds ${this.rankLabel(heldElsewhere.rank)} in this contest.`,
          409
        );
      }

      const payload = {
        contest_id: contest.id,
        user_id: submission.user_id,
        submission_id: submission.id,
        rank,
        prize: prizeValue
      };

      const existing = await contestRepository.findWinnerByContestAndRank(contest.id, rank, t);
      if (existing) {
        await contestRepository.updateWinner(existing.id, payload, t);
        return existing.id;
      }

      const created = await contestRepository.createWinner(payload, t);
      return created.id;
    }).then(async () => {
      // Dùng lại đúng một lần tra cứu (kèm user) cho cả thông báo cá nhân lẫn
      // nội dung thông báo công khai - không truy vấn lại bài dự thi hai lần.
      const announcementService = require('./announcement.service');
      const submission = await contestRepository.findSubmissionById(data.submission_id);

      if (submission) {
        // 1. Activity Notification cá nhân - phát ngay, không qua duyệt.
        //    Có sẵn từ Sprint 5 gốc, giữ nguyên hành vi.
        await announcementService.notifyContestWinner({
          contestId: contest.id,
          contestTitle: contest.title,
          userId: submission.user_id,
          rankLabel: this.rankLabel(rank)
        });

        // 2. Contest Winner Announcement công khai (Part 2 + Part 3: "Replace
        //    Announcement") - người thắng + người tham gia + chủ cuộc thi,
        //    CHƯA phát hành. Admin xem trước rồi mới bấm Publish (Part 6).
        const participantIds = await contestRepository.findParticipantUserIds(contest.id);
        await announcementService.createContestWinnerAnnouncement({
          contestId: contest.id,
          rank,
          contestTitle: contest.title,
          rankLabel: this.rankLabel(rank),
          winnerUsername: submission.user ? submission.user.username : null,
          prize: prizeValue,
          recipientUserIds: [submission.user_id, contest.author_id, ...participantIds]
        });
      }
      return this.getWinnersForContest(contest.id, access);
    });
  }

  /**
   * Gỡ giải của một hạng.
   * Không có gì để phát nữa nên Contest Winner Announcement của hạng này bị
   * dọn (Part 3) - không tự bịa ra một thông báo "giải đã bị gỡ".
   */
  async removeWinner(idOrSlug, rank, access) {
    this.assertIsAdmin(access);

    const contest = await this.assertContestJudgeable(idOrSlug);
    const parsedRank = this.assertRankValid(rank);

    const existing = await contestRepository.findWinnerByContestAndRank(contest.id, parsedRank);
    if (!existing) throw httpError('No winner is set for that rank.', 404);

    await contestRepository.deleteWinner(existing.id);

    const announcementService = require('./announcement.service');
    await announcementService.retractContestWinnerAnnouncement(contest.id, parsedRank);

    return this.getWinnersForContest(contest.id, access);
  }

  /**
   * Bản xem trước Contest Winner Announcement của một hạng (Part 6).
   * Mỏng - chỉ kiểm tra quyền + tồn tại cuộc thi rồi giao hẳn cho
   * announcementService, không đọc thẳng bảng announcements ở tầng này.
   */
  async getWinnerAnnouncementPreview(idOrSlug, rank, access) {
    this.assertIsAdmin(access);
    const contest = await this.assertContestJudgeable(idOrSlug);
    const parsedRank = this.assertRankValid(rank);

    const announcementService = require('./announcement.service');
    return announcementService.getContestWinnerAnnouncementPreview(contest.id, parsedRank);
  }

  /** Phát hành Contest Winner Announcement của một hạng (Part 6). */
  async publishWinnerAnnouncement(idOrSlug, rank, access, options = {}) {
    this.assertIsAdmin(access);
    const contest = await this.assertContestJudgeable(idOrSlug);
    const parsedRank = this.assertRankValid(rank);

    const announcementService = require('./announcement.service');
    return announcementService.publishContestWinnerAnnouncement(
      contest.id, parsedRank, access, options
    );
  }

  presentWinner(winner) {
    const plain = typeof winner.toJSON === 'function' ? winner.toJSON() : winner;
    const user = plain.user || null;
    const profile = user && user.profile ? user.profile : null;

    return {
      id: plain.id,
      contest_id: plain.contest_id,
      rank: Number(plain.rank),
      rankLabel: this.rankLabel(plain.rank),
      prize: plain.prize || null,
      awarded_at: plain.created_at,
      user: user ? {
        ...user,
        // Khối "Winner profile" (Contest Detail / My Winning History) - tên
        // hiển thị + ảnh đại diện, cùng nguồn dữ liệu với mọi nơi khác trên site
        // (user_profiles), không dựng bảng hồ sơ riêng cho module Contest.
        displayName: profile && (profile.first_name || profile.last_name)
          ? [profile.first_name, profile.last_name].filter(Boolean).join(' ')
          : user.username,
        avatarUrl: profile ? profile.avatar_url : null
      } : null,
      submission: plain.submission || null,
      contest: plain.contest || null,
      /**
       * THU HỒI (Hall of Fame - Sprint 5 Extension).
       *
       * Giải bị thu hồi KHÔNG biến mất khỏi trang chi tiết cuộc thi: lịch sử
       * được giữ nguyên và trang chỉ hiện "Winner revoked". Nhờ đặt ở đây -
       * hàm trình bày DÙNG CHUNG - Contest Detail, Contest Center và API
       * /winners đều thấy cùng một trạng thái, không nơi nào tự suy diễn.
       *
       * Trang Hall of Fame CÔNG KHAI thì lọc hẳn ở tầng truy vấn (scope
       * status=active), nên bản bị thu hồi không bao giờ tới đó.
       */
      isRevoked: plain.status === 'revoked',
      revokeReason: plain.revoke_reason || null
    };
  }

  /**
   * Danh sách giải của một cuộc thi + ba con số mà Task 3 yêu cầu.
   * Áp dụng CHÍNH sách xem chi tiết đang có (bản nháp / bị khoá không lộ ra
   * ngoài), nên không có quy tắc hiển thị thứ hai.
   */
  async getWinnersForContest(idOrSlug, access) {
    const result = await this.findByIdForViewer(idOrSlug, access);
    // 'blocked' cũng phải rơi vào đây: bảng vàng của một cuộc thi đã bị khoá
    // không được lộ ra ngoài (xem applyDetailPolicy).
    if (result.state !== 'ok') throw httpError('Contest not found', 404);

    const rows = await contestRepository.findWinnersByContest(result.contest.id);
    return {
      winners: rows.map(w => this.presentWinner(w)),
      hasWinner: rows.length > 0,
      winnerCount: rows.length,
      winnerStatus: this.winnerStatusOf(rows.length)
    };
  }

  /** Profile > Contest Center > My Winning History. */
  async getMyWinningHistory(userId) {
    if (!userId) return [];
    const rows = await contestRepository.findWinsByUser(userId);
    return rows.map(w => this.presentWinner(w));
  }

  // ------------------------------------------------------------------
  // 6. CÁC HÀM CÓ SẴN (trang chi tiết / like / bình luận / winners)
  //    Giữ nguyên hành vi; chỉ chuyển phần truy vấn xuống repository.
  // ------------------------------------------------------------------
  async getAllContests(filters) {
    return contestRepository.findAll(filters, {
      publishStatus: Contest.PUBLISH_STATUS.PUBLISHED
    });
  }

  /**
   * Dữ liệu trang chi tiết.
   *
   * Trả về một trong ba thứ, và QUYẾT ĐỊNH nằm ở đây chứ không ở view:
   *   null                          -> không tồn tại (controller trả 404)
   *   { blocked: true, banReason }  -> đã bị khoá (controller vẽ trang chặn, 200)
   *   payload đầy đủ                -> xem bình thường
   *
   * Payload "blocked" cố ý KHÔNG chứa tiêu đề, mô tả, ảnh, thể lệ, giải thưởng,
   * bình luận, lượt thích, bảng vàng hay bất kỳ trường nào khác - chỉ đúng lý do
   * khoá. Nhờ vậy dù client có tự vẽ lại trang cũng không còn gì để hiển thị.
   */
  async getContestDetailPayload(idOrSlug, access) {
    const result = await this.findByIdForViewer(idOrSlug, access);
    if (result.state === 'not_found') return null;

    if (result.state === 'blocked') {
      return { blocked: true, banReason: result.banReason };
    }

    const contest = result.contest;
    const targetIds = [String(contest.id), contest.slug].filter(Boolean);

    /**
     * Lượt xem: tăng khi có người MỞ trang chi tiết.
     * KHÔNG tính lượt của chính tác giả, nếu không con số trên trang Statistics
     * chỉ phản ánh số lần chủ cuộc thi tự bấm F5. Admin vẫn được tính vì họ là
     * người xem thật của mọi cuộc thi trừ cuộc thi của chính họ.
     */
    if (!result.isOwner) {
      await contestRepository.incrementViewCount(contest.id);
    }

    const rawComments = await contestRepository.findCommentsForTarget(targetIds, 'contest');
    const userIds = [...new Set(rawComments.map(c => c.user_id))].filter(Boolean);
    const users = await contestRepository.findUsersByIds(userIds);
    const userMap = {};
    users.forEach(u => { userMap[u.id] = u; });

    // Danh sách trao giải cho khối Winners trên trang chi tiết (Sprint 5).
    const winnerRows = await contestRepository.findWinnersByContest(contest.id);

    const totalLikes = await contestRepository.countLikes(contest.id, 'contest');
    let isLiked = false;
    if (access && access.userId) {
      isLiked = !!(await contestRepository.findUserLike(access.userId, contest.id, 'contest'));
    }

    return {
      ...contest.toJSON(),
      comments: rawComments.map(c => ({ ...c, author: userMap[c.user_id] || { username: 'Anonymous' } })),
      totalLikes,
      isLiked,
      canManage: result.canManage,
      // Sprint 3 - Quick Actions ngay trên trang chi tiết.
      // isOwner tách riêng khỏi canManage vì trang Statistics thuộc khu vực
      // NGƯỜI TỔ CHỨC; admin quản lý ở /admin chứ không ở /profile.
      isOwner: result.isOwner,
      // Sprint 5 - khối Winners.
      winners: winnerRows.map(w => this.presentWinner(w)),
      hasWinner: winnerRows.length > 0,
      winnerCount: winnerRows.length,
      winnerStatus: this.winnerStatusOf(winnerRows.length)
    };
  }

  async submitEntry(contestId, data, userId) {
    return contestRepository.createSubmission({ ...data, contest_id: contestId, user_id: userId });
  }

  async toggleLike(userId, targetId, targetType) {
    return contestRepository.toggleLike(userId, targetId, targetType);
  }

  async countContestLikes(contestId) {
    return contestRepository.countLikes(contestId, 'contest');
  }

  async addComment(data, userId, dailyLimitMeta) {
    const comment = await contestRepository.addComment({ ...data, user_id: userId });
    if (dailyLimitMeta) {
      await dailyLimitService.increment(userId, 'comment', dailyLimitMeta.todayDate, dailyLimitMeta.record);
    }
    return comment;
  }

  async getWinners(filters = {}) {
    const { contestId, contestName, year } = filters;
    const where = contestId ? { contest_id: contestId } : {};
    const contestWhere = contestName
      ? { title: { [require('sequelize').Op.like]: `%${String(contestName).trim()}%` } }
      : null;

    const winners = await contestRepository.findWinnersDetailed(where, contestWhere);
    if (!year) return winners;

    return winners.filter(w => {
      const date = w.contest?.start_date || w.created_at;
      return new Date(date).getFullYear().toString() === String(year);
    });
  }

  async toggleBanContest(id, banReason) {
    return contestRepository.toggleBanContest(id, banReason);
  }
}

module.exports = new ContestService();
