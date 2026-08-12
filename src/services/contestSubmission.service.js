'use strict';
const submissionRepository = require('../repositories/contestSubmission.repository');
// Epic 1, Sprint B Phần 3.6: xoá / khôi phục bài dự thi đi qua nền tảng vòng
// đời dùng chung. Duyệt bài (moderate) và trao giải KHÔNG đổi.
const lifecycleEngine = require('./lifecycleEngine.service');
const contestEntryLifecycleAdapter = require('./contestEntryLifecycle.adapter');
const { LifecycleContext, LifecyclePermission } = require('./lifecycleContext');
const { LifecycleEvent } = require('../models');
const contestService = require('./contest.service');
const recipeService = require('./recipe.service');
const settingService = require('./setting.service');
const { ContestSubmission, Contest } = require('../models');

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * TẦNG NGHIỆP VỤ CHO BÀI DỰ THI (Contest Entries).
 *
 * ------------------------------------------------------------------
 * TÁI SỬ DỤNG, KHÔNG VIẾT LẠI
 * ------------------------------------------------------------------
 *   - resolveViewerAccess()  -> contestService (chính nó uỷ quyền tiếp cho
 *                               recipeService). Quyền là của NGƯỜI DÙNG, không
 *                               của module, nên không có hệ phân quyền thứ hai.
 *   - findByIdForViewer()    -> contestService, để quy tắc "cuộc thi nào được
 *                               nhìn thấy" chỉ tồn tại ở đúng một chỗ.
 *
 * ------------------------------------------------------------------
 * MA TRẬN QUYỀN (theo đề bài)
 * ------------------------------------------------------------------
 *   Guest / Free : XEM cuộc thi và XEM bài dự thi (đã duyệt). Không nộp bài.
 *   Premium      : nộp bài + sửa/xoá BÀI CỦA CHÍNH MÌNH.
 *   VIP          : giống Premium (suy ra từ giá gói > 0).
 *   Admin        : toàn quyền, xem mọi bài, đổi trạng thái duyệt, xoá bài bất kỳ.
 */
class ContestSubmissionService {
  async resolveViewerAccess(dbUser) {
    return contestService.resolveViewerAccess(dbUser);
  }

  get statusOptions() {
    return Object.values(ContestSubmission.STATUS);
  }

  // ------------------------------------------------------------------
  // 1. PHẠM VI & HIỂN THỊ
  // ------------------------------------------------------------------
  buildScope(access, filters = {}) {
    const scope = {};

    if (filters.contest_id) scope.contestId = filters.contest_id;

    if (access && access.isAdmin) {
      // Admin xem mọi trạng thái; chỉ lọc khi chủ động chọn.
      if (filters.status) scope.status = filters.status;
      if (filters.contest_title) scope.contestTitle = filters.contest_title;
      if (filters.user_id) scope.userId = filters.user_id;
    } else if (access && access.userId) {
      // Thành viên: bài đã duyệt + bài của chính mình ở mọi trạng thái.
      scope.approvedOrOwnedBy = access.userId;
    } else {
      // Khách: chỉ bài đã duyệt.
      scope.status = ContestSubmission.STATUS.APPROVED;
    }

    return scope;
  }

  // excerptLength mac dinh 180 khop voi contest.excerpt_length trong Control
  // Center - dung CHUNG mot key voi contest.service de tranh trung gia tri
  // (truoc Sprint 9 Part 3, Contest va Contest Entries moi noi tu giu mot
  // hang so 180 rieng).
  buildExcerpt(content, excerptLength = 180) {
    const text = String(content || '').replace(/\s+/g, ' ').trim();
    return text.length > excerptLength
      ? `${text.slice(0, excerptLength).trimEnd()}…`
      : text;
  }

  /**
   * Cuộc thi kèm theo bài dự thi có còn nhận sửa đổi không.
   *
   * Dùng CHUNG bộ điều kiện với assertContestAcceptsEntries (đã xuất bản +
   * chưa 'closed' + chưa quá hạn) nhưng ở dạng boolean thay vì ném lỗi, để
   * giao diện biết có nên hiện nút "Quick Edit" hay không. Không có quy tắc
   * thứ hai: nếu ba điều kiện này đổi thì cả hai nơi đổi theo.
   */
  isContestOpen(contest) {
    if (!contest) return false;
    if (contest.publish_status !== Contest.PUBLISH_STATUS.PUBLISHED) return false;
    if (contest.status === Contest.STATUS.CLOSED) return false;
    if (contest.end_date && new Date(contest.end_date).getTime() < Date.now()) return false;
    return true;
  }

  // `contestSettings` do noi goi truyen xuong (da fetch san) - neu khong co
  // thi tu doc tu Control Center (settingService co cache rieng).
  async presentCard(submission, access, contestSettings) {
    const settings = contestSettings || await settingService.getContestSettings();
    const plain = typeof submission.toJSON === 'function' ? submission.toJSON() : submission;
    const isOwner = !!(access && access.userId) && plain.user_id === access.userId;
    const isAdmin = !!(access && access.isAdmin);
    const contestOpen = this.isContestOpen(plain.contest);

    return {
      id: plain.id,
      contest_id: plain.contest_id,
      title: plain.title,
      excerpt: this.buildExcerpt(plain.content, settings.excerptLength),
      image_url: plain.image_url,
      status: plain.status,
      created_at: plain.created_at,
      updated_at: plain.updated_at,
      user: plain.user || null,
      contest: plain.contest || null,
      isOwner,
      // Cờ cho View: hiện nút Sửa / Xoá. Admin duyệt bài ở trang quản trị.
      canManage: isOwner || isAdmin,
      canModerate: isAdmin,
      // Sprint 3 - Quick Edit "nếu còn sửa được".
      // Tác giả chỉ sửa được khi cuộc thi còn mở; admin không bị hạn chót chặn
      // (đúng với nhánh !access.isAdmin trong update()).
      contestOpen,
      canEdit: isAdmin || (isOwner && contestOpen)
    };
  }

  async findAllForViewer(filters = {}, access) {
    /**
     * Xem bài dự thi CỦA MỘT CUỘC THI cụ thể thì phải xem được cuộc thi đó đã.
     *
     * Nếu không, danh sách bài dự thi trở thành cửa sau: cuộc thi bị khoá đã
     * biến mất khỏi trang chi tiết nhưng vẫn liệt kê được toàn bộ bài dự thi
     * qua ?contest_id=... Admin bỏ qua bước này (họ xem được mọi thứ).
     */
    if (filters.contest_id && !(access && access.isAdmin)) {
      const contestState = await contestService.findByIdForViewer(filters.contest_id, access);
      if (contestState.state !== 'ok') {
        return { count: 0, rows: [] };
      }
    }

    const scope = this.buildScope(access, filters);
    const contestSettings = await settingService.getContestSettings();
    const result = await submissionRepository.findAll(
      {
        page: filters.page,
        limit: filters.limit || contestSettings.entriesPageSize,
        search: filters.search,
        sort: filters.sort
      },
      scope
    );
    return {
      count: result.count,
      rows: await Promise.all(result.rows.map(row => this.presentCard(row, access, contestSettings)))
    };
  }

  // ------------------------------------------------------------------
  // 2. CHI TIẾT
  // ------------------------------------------------------------------
  applyDetailPolicy(submission, access) {
    if (!submission) return { state: 'not_found' };

    const isOwner = !!(access && access.userId) && submission.user_id === access.userId;
    const isAdmin = !!(access && access.isAdmin);

    /**
     * Cuộc thi bị khoá thì bài dự thi của nó cũng không xem được nữa - kể cả
     * với chủ bài. Nếu không, trang chặn của cuộc thi vẫn có thể bị đi vòng qua
     * đường dẫn trực tiếp tới từng bài dự thi.
     * Chỉ admin còn xem được, để kiểm duyệt.
     */
    if (submission.contest && submission.contest.is_banned && !isAdmin) {
      return { state: 'not_found' };
    }

    // Bài chưa duyệt / bị từ chối chỉ tác giả và admin nhìn thấy - người khác
    // coi như không tồn tại (không tiết lộ bài có tồn tại hay không).
    if (submission.status !== ContestSubmission.STATUS.APPROVED && !isOwner && !isAdmin) {
      return { state: 'not_found' };
    }

    return {
      state: 'ok',
      submission,
      isOwner,
      canManage: isOwner || isAdmin,
      canModerate: isAdmin
    };
  }

  async findByIdForViewer(id, access) {
    const submission = await submissionRepository.findById(id);
    return this.applyDetailPolicy(submission, access);
  }

  // ------------------------------------------------------------------
  // 3. QUY TẮC NỘP BÀI
  // ------------------------------------------------------------------

  /**
   * Chốt chặn quyền NỘP BÀI.
   * Guest -> 401; Free Member -> 403 kèm lời mời nâng cấp.
   * `canAuthor` do recipeService tính từ giá gói -> quy tắc "phải có gói trả
   * phí" chỉ tồn tại ở đúng một chỗ trong toàn hệ thống.
   */
  assertCanSubmit(access) {
    if (!access || !access.isAuthenticated) {
      throw httpError('You must be signed in to enter a contest.', 401);
    }
    if (!access.canAuthor) {
      throw httpError(
        'Entering contests is a members-only feature. Upgrade your plan to submit an entry.',
        403
      );
    }
  }

  /**
   * Cuộc thi có đang nhận bài không.
   * Gộp 4 quy tắc của đề bài vào một chỗ để trang nộp bài và API không thể
   * lệch nhau:
   *   - cuộc thi phải tồn tại (chưa bị xoá mềm)
   *   - phải đã xuất bản
   *   - không được ở trạng thái 'closed'
   *   - không được quá hạn end_date
   */
  async assertContestAcceptsEntries(contestIdOrSlug, access) {
    // findByIdForViewer đã áp chính sách bản nháp / đã xoá / bị khoá.
    // Phải xét state !== 'ok': trạng thái 'blocked' (cuộc thi bị khoá) cũng
    // KHÔNG được nhận bài, kể cả từ chính tác giả cuộc thi.
    const result = await contestService.findByIdForViewer(contestIdOrSlug, access);
    if (result.state !== 'ok') {
      throw httpError('Contest not found', 404);
    }

    const contest = result.contest;

    // Bản nháp: chủ cuộc thi tự nhìn thấy được nhưng KHÔNG ai nộp bài được.
    if (contest.publish_status !== Contest.PUBLISH_STATUS.PUBLISHED) {
      throw httpError('This contest has not been published yet.', 400);
    }

    if (contest.status === Contest.STATUS.CLOSED) {
      throw httpError('This contest is closed and is no longer accepting entries.', 400);
    }

    if (contest.end_date && new Date(contest.end_date).getTime() < Date.now()) {
      throw httpError('The deadline for this contest has passed.', 400);
    }

    return contest;
  }

  // Một người chỉ được có MỘT bài dự thi chưa xoá trong mỗi cuộc thi.
  async assertNoDuplicate(contestId, userId) {
    const existing = await submissionRepository.findByContestAndUser(contestId, userId);
    if (existing) {
      throw httpError('You have already entered this contest. Edit your existing entry instead.', 409);
    }
  }

  async getOwnedSubmission(id, access) {
    if (!access || !access.isAuthenticated) {
      throw httpError('You must be signed in to manage your entries.', 401);
    }

    const existing = await submissionRepository.findById(id);
    if (!existing) throw httpError('Entry not found', 404);

    const isOwner = !!access.userId && existing.user_id === access.userId;
    if (!isOwner && !access.isAdmin) {
      throw httpError('You can only manage your own entries.', 403);
    }
    return existing;
  }

  // ------------------------------------------------------------------
  // 4. CRUD
  // ------------------------------------------------------------------

  /**
   * Lọc payload trước khi ghi DB.
   * - user_id / contest_id / id : không bao giờ nhận từ client
   * - status                    : chỉ admin (duyệt / từ chối)
   */
  sanitizeWritePayload(data = {}, access) {
    const allowed = ['title', 'content', 'image_url'];
    const payload = {};
    for (const key of allowed) {
      if (data[key] !== undefined) payload[key] = data[key];
    }

    // "Không có ảnh" luôn là NULL, không phải chuỗi rỗng (cùng quy ước với Tips).
    if (payload.image_url !== undefined) {
      const url = String(payload.image_url).trim();
      payload.image_url = url === '' ? null : url;
    }

    if (access && access.isAdmin && data.status !== undefined) {
      payload.status = data.status;
    }

    return payload;
  }

  async create(contestIdOrSlug, data, access) {
    this.assertCanSubmit(access);

    const contest = await this.assertContestAcceptsEntries(contestIdOrSlug, access);
    await this.assertNoDuplicate(contest.id, access.userId);

    const payload = this.sanitizeWritePayload(data, access);
    payload.contest_id = contest.id;
    payload.user_id = access.userId;          // luôn lấy từ phiên đăng nhập
    payload.status = ContestSubmission.STATUS.PENDING; // bài mới luôn chờ duyệt

    const created = await submissionRepository.create(payload);
    return submissionRepository.findById(created.id);
  }

  async update(id, data, access) {
    const existing = await this.getOwnedSubmission(id, access);

    // Tác giả chỉ được sửa khi cuộc thi còn nhận bài; admin thì không bị chặn
    // (admin cần sửa/kiểm duyệt cả sau khi cuộc thi đóng).
    if (!access.isAdmin) {
      await this.assertContestAcceptsEntries(existing.contest_id, access);
    }

    const payload = this.sanitizeWritePayload(data, access);
    if (Object.keys(payload).length > 0) {
      await submissionRepository.update(id, payload);
    }
    return submissionRepository.findById(id);
  }

  // ==================================================================
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.6)
  // ==================================================================

  /** Dịch quyền SẴN CÓ (getOwnedSubmission) sang kết quả engine đọc được. */
  async lifecyclePermission(id, access) {
    if (!access || !access.isAuthenticated) {
      throw httpError('You must be signed in to manage your entries.', 401);
    }

    const existing = await submissionRepository.findByIdIncludingDeleted(id);
    if (existing) {
      const isOwner = !!access.userId && existing.user_id === access.userId;
      if (!isOwner && !access.isAdmin) {
        return LifecyclePermission.deny(
          'You can only manage your own entries.',
          LifecycleEvent.ACTOR_ROLES.OWNER,
          access.userId || null
        );
      }
    }

    return new LifecyclePermission({
      actorId: access.userId || null,
      actorRole: access.isAdmin
        ? LifecycleEvent.ACTOR_ROLES.ADMIN
        : LifecycleEvent.ACTOR_ROLES.OWNER,
      allowed: true
    });
  }

  async lifecycleContext(id, access, extra = {}) {
    return new LifecycleContext({
      permission: await this.lifecyclePermission(id, access),
      adapter: contestEntryLifecycleAdapter,
      strategy: contestEntryLifecycleAdapter.strategy,
      source: access && access.isAdmin
        ? LifecycleEvent.SOURCES.ADMIN
        : LifecycleEvent.SOURCES.USER,
      ...extra
    });
  }

  /**
   * Xoá = CHUYỂN VÀO THÙNG RÁC.
   *
   * Adapter CHẶN nếu bài đã đoạt giải - xoá mềm không kích hoạt khoá ngoại
   * SET NULL, nhưng Hall of Fame sẽ mất phần tác phẩm. Xem chú thích ở
   * contestEntryLifecycle.adapter.
   */
  async delete(id, access, options = {}) {
    const context = await this.lifecycleContext(id, access, options);

    await lifecycleEngine.transition({
      entityType: 'contest_entry',
      entityId: id,
      event: LifecycleEvent.EVENTS.DELETE_APPROVED,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.DELETE_APPROVED
    }, context);

    await lifecycleEngine.transition({
      entityType: 'contest_entry',
      entityId: id,
      event: LifecycleEvent.EVENTS.MOVED_TO_TRASH,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.TRASH
    }, context);

    return true;
  }

  /** Khôi phục từ Thùng rác. Kết quả duyệt bài giữ nguyên. */
  async restore(id, access, options = {}) {
    const context = await this.lifecycleContext(id, access, options);
    await lifecycleEngine.transition({
      entityType: 'contest_entry',
      entityId: id,
      event: LifecycleEvent.EVENTS.RESTORED,
      toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.ACTIVE
    }, context);
    return { id, restored: true };
  }

  /** Nhật ký vòng đời của MỘT bài dự thi. */
  async getLifecycleTimeline(id, access) {
    const permission = await this.lifecyclePermission(id, access);
    if (!permission.allowed) throw httpError(permission.reason, 403);

    const events = await lifecycleEngine.getTimeline('contest_entry', id);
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

  // Đổi trạng thái duyệt - CHỈ admin (Judge Entries / Change Entry Status).
  async moderate(id, status, access) {
    if (!access || !access.isAdmin) {
      throw httpError('Administrator access is required.', 403);
    }
    if (!this.statusOptions.includes(status)) {
      throw httpError(`Status must be one of: ${this.statusOptions.join(', ')}`, 400);
    }

    const existing = await submissionRepository.findById(id);
    if (!existing) throw httpError('Entry not found', 404);

    await submissionRepository.update(id, { status });
    return submissionRepository.findById(id);
  }

  // ------------------------------------------------------------------
  // 5. DỮ LIỆU CHO FORM / PROFILE / QUẢN TRỊ
  // ------------------------------------------------------------------
  async getEditableSubmission(id, access) {
    return this.getOwnedSubmission(id, access);
  }

  async findMineForProfile(userId, access) {
    if (!userId) return [];
    const rows = await submissionRepository.findByUser(userId);
    return Promise.all(rows.map(row => this.presentCard(row, access)));
  }

  /**
   * Số liệu "bài dự thi TÔI ĐÃ NỘP" cho trang Contest Center > Overview.
   *
   * Đếm ngay trên danh sách đã tải thay vì bắn thêm truy vấn GROUP BY: một
   * người dùng chỉ có tối đa một bài mỗi cuộc thi nên tập này luôn nhỏ, và
   * findMineForProfile vốn đã được trang My Entries dùng lại.
   */
  async getMyEntryStats(userId, access) {
    const rows = await this.findMineForProfile(userId, access);
    const count = status => rows.filter(r => r.status === status).length;

    return {
      submitted: rows.length,
      pending: count(ContestSubmission.STATUS.PENDING),
      approved: count(ContestSubmission.STATUS.APPROVED),
      rejected: count(ContestSubmission.STATUS.REJECTED),
      editable: rows.filter(r => r.canEdit).length
    };
  }

  async findAllForAdmin(filters = {}, access) {
    if (!access || !access.isAdmin) {
      throw httpError('Administrator access is required.', 403);
    }
    return this.findAllForViewer(filters, access);
  }

  // Bài dự thi hiện có của người dùng trong một cuộc thi (để trang nộp bài biết
  // nên hiện form Tạo hay chuyển sang Sửa).
  async findMineForContest(contestId, access) {
    if (!access || !access.userId) return null;
    const existing = await submissionRepository.findByContestAndUser(contestId, access.userId);
    return existing ? await this.presentCard(existing, access) : null;
  }

  async countForContest(contestId) {
    return submissionRepository.countByContest(contestId, ContestSubmission.STATUS.APPROVED);
  }

  // Danh mục dùng chung - giữ để controller không phải biết service nào sở hữu.
  async getCategories() {
    return recipeService.getCategories();
  }
}

module.exports = new ContestSubmissionService();
