'use strict';
const tipRepository = require('../repositories/tip.repository');
const recipeService = require('./recipe.service');
const settingService = require('./setting.service');
// Epic 1, Sprint B Phần 3.2: xoá / khôi phục / xoá vĩnh viễn đi qua nền tảng
// vòng đời dùng chung. Service không còn tự gọi deleteWithChildren nữa.
const lifecycleEngine = require('./lifecycleEngine.service');
const tipLifecycleAdapter = require('./tipLifecycle.adapter');
const { LifecycleContext, LifecyclePermission } = require('./lifecycleContext');
const { Tip, LifecycleEvent } = require('../models');

const LC_STATES = LifecycleEvent.LIFECYCLE_STATES;
const LC_EVENTS = LifecycleEvent.EVENTS;

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * TẦNG NGHIỆP VỤ CHO TIPS.
 *
 * ------------------------------------------------------------------
 * TÁI SỬ DỤNG, KHÔNG VIẾT LẠI
 * ------------------------------------------------------------------
 * Ba thứ dưới đây được UỶ QUYỀN hoàn toàn cho recipeService - module Recipes là
 * bản triển khai tham chiếu và cũng là nơi duy nhất định nghĩa chúng:
 *
 *   1. resolveViewerAccess()   - cấp thành viên của người xem. Quyền là của
 *                                NGƯỜI DÙNG chứ không của từng module, nên
 *                                Tips không được có hệ thống phân quyền thứ hai.
 *   2. getCategories() /
 *      assertCategoriesExist() - bảng `categories` dùng chung cho cả hai module.
 *   3. slugify()               - thuần tuý xử lý chuỗi, không có gì riêng của Recipes.
 *
 * ------------------------------------------------------------------
 * MA TRẬN QUYỀN (theo đề bài)
 * ------------------------------------------------------------------
 *   Guest / Free   : XEM tip. Không tạo / sửa / xoá.
 *   Premium        : xem + tạo + sửa/xoá TIP CỦA CHÍNH MÌNH + tải ảnh.
 *   VIP            : giống hệt Premium (suy ra từ giá gói > 0, không có nhánh
 *                    if riêng nào cho VIP).
 *   Admin          : toàn quyền với mọi tip, quản lý Featured và Status.
 *   Bản nháp       : chỉ chủ sở hữu và admin nhìn thấy.
 *
 * KHÁC BIỆT DUY NHẤT so với Recipes: Tips KHÔNG có nội dung thu phí. Không có
 * required_plan_id, không có trạng thái "locked", không có teaser - vì Guest và
 * Free Member đều được xem đầy đủ mọi tip đã xuất bản.
 */
class TipService {
  // ------------------------------------------------------------------
  // 1. QUYỀN XEM
  // ------------------------------------------------------------------
  /**
   * @param {Object|null} dbUser Bản ghi User đã đọc từ DB (auth.middleware.
   *        resolveAuthUser cung cấp - một truy vấn cho cả request).
   */
  async resolveViewerAccess(dbUser) {
    return recipeService.resolveViewerAccess(dbUser);
  }

  get statusOptions() {
    return Object.values(Tip.STATUS);
  }

  get sortOptions() {
    return ['newest', 'oldest', 'featured'];
  }

  // Danh mục dùng chung với Recipes.
  async getCategories() {
    return recipeService.getCategories();
  }

  /**
   * Phạm vi truy vấn bắt buộc, suy ra từ quyền người xem.
   * Đây là chốt chặn server-side: tham số ?status=draft từ client bị bỏ qua nếu
   * người xem không phải admin.
   */
  buildScope(access, filters = {}) {
    const scope = {};

    if (access && access.canSeeDrafts) {
      // Admin xem được mọi trạng thái; chỉ lọc khi admin chủ động chọn.
      if (filters.status) scope.status = filters.status;
    } else if (access && access.userId) {
      // Thành viên: bài đã xuất bản + BẢN NHÁP CỦA CHÍNH MÌNH.
      // (Cùng quy ước với recipeService/contestService.buildScope.)
      scope.publishedOrOwnedBy = access.userId;
    } else {
      // Khách: chỉ bài đã xuất bản.
      scope.status = Tip.STATUS.PUBLISHED;
    }

    // Bộ lọc người dùng chọn - chỉ được thu hẹp thêm, không nới quyền.
    if (filters.featured !== undefined && filters.featured !== '') {
      scope.isFeatured = filters.featured === true || filters.featured === 'true';
    }

    return scope;
  }

  // ------------------------------------------------------------------
  // 2. DANH SÁCH & TÌM KIẾM
  // ------------------------------------------------------------------
  async findAllForViewer(filters = {}, access) {
    const scope = this.buildScope(access, filters);
    const tipSettings = await settingService.getTipSettings();

    const result = await tipRepository.findAll(
      {
        page: filters.page,
        limit: filters.limit || tipSettings.defaultPageSize,
        search: filters.search,
        category: filters.category,
        sort: filters.sort
      },
      scope
    );

    return {
      count: result.count,
      rows: await Promise.all(result.rows.map(row => this.presentCard(row, access, tipSettings)))
    };
  }

  // "Latest" là nhãn suy ra từ created_at (không có cột trong DB). windowDays
  // mac dinh lay tu Tip.LATEST_WINDOW_DAYS - fallback an toan neu goi ham nay
  // ma khong qua Control Center (vd script/test).
  isLatest(createdAt, windowDays = Tip.LATEST_WINDOW_DAYS) {
    if (!createdAt) return false;
    const ageMs = Date.now() - new Date(createdAt).getTime();
    return ageMs >= 0 && ageMs <= windowDays * 24 * 60 * 60 * 1000;
  }

  // Cắt nội dung thành đoạn tóm tắt cho thẻ Tip. excerptLength mac dinh 180
  // khop voi tips.excerpt_length trong Control Center - fallback an toan.
  buildExcerpt(content, excerptLength = 180) {
    const text = String(content || '').replace(/\s+/g, ' ').trim();
    return text.length > excerptLength
      ? `${text.slice(0, excerptLength).trimEnd()}…`
      : text;
  }

  // Dữ liệu một thẻ Tip ngoài danh sách. Không trả nguyên `content` để danh
  // sách nhẹ và trang chi tiết vẫn là nơi duy nhất hiển thị nội dung đầy đủ.
  // `tipSettings` do noi goi truyen xuong (da fetch san cho phan trang) -
  // neu khong co thi tu doc tu Control Center (settingService co cache rieng).
  async presentCard(tip, access, tipSettings) {
    const settings = tipSettings || await settingService.getTipSettings();
    const plain = typeof tip.toJSON === 'function' ? tip.toJSON() : tip;
    const isOwner = !!(access && access.userId) && plain.user_id === access.userId;

    return {
      id: plain.id,
      title: plain.title,
      slug: plain.slug,
      excerpt: this.buildExcerpt(plain.content, settings.excerptLength),
      thumbnail_url: plain.thumbnail_url,
      status: plain.status,
      is_featured: !!plain.is_featured,
      isLatest: this.isLatest(plain.created_at, settings.latestWindowDays),
      categories: plain.categories || [],
      author: plain.author || null,
      created_at: plain.created_at,
      isOwner,
      // Cờ cho View: có hiện nút Sửa / Xoá trên thẻ hay không.
      canManage: isOwner || !!(access && access.isAdmin)
    };
  }

  // ------------------------------------------------------------------
  // 3. CHI TIẾT
  //
  // Chỉ có hai trạng thái: 'not_found' và 'ok'. Không có 'locked' vì Tips
  // không phải nội dung thu phí.
  // ------------------------------------------------------------------
  applyDetailPolicy(tip, access) {
    if (!tip) return { state: 'not_found' };

    const isOwner = !!(access && access.userId) && tip.user_id === access.userId;

    // Bản nháp không bao giờ lộ ra ngoài: coi như không tồn tại, để thông báo
    // lỗi không tiết lộ rằng bài viết có tồn tại.
    if (tip.status !== Tip.STATUS.PUBLISHED && !isOwner && !(access && access.isAdmin)) {
      return { state: 'not_found' };
    }

    return { state: 'ok', tip, isOwner, canManage: isOwner || !!(access && access.isAdmin) };
  }

  async findByIdForViewer(id, access) {
    const tip = await tipRepository.findById(id);
    return this.applyDetailPolicy(tip, access);
  }

  async findBySlugForViewer(slug, access) {
    const tip = await tipRepository.findBySlug(slug);
    return this.applyDetailPolicy(tip, access);
  }

  // ------------------------------------------------------------------
  // 4. CRUD - quyền đăng bài & quyền sở hữu
  // ------------------------------------------------------------------

  async buildUniqueSlug(desiredSlug, title, currentId = null) {
    // slugify dùng chung với Recipes (bỏ dấu tiếng Việt, đ -> d...).
    const base = recipeService.slugify(desiredSlug || title) || 'tip';
    let candidate = base;
    let counter = 2;

    // eslint-disable-next-line no-constant-condition
    while (true) {
      const existing = await tipRepository.findIdBySlug(candidate);
      if (!existing || (currentId && existing.id === currentId)) return candidate;
      candidate = `${base}-${counter++}`;
    }
  }

  /**
   * Lọc payload trước khi ghi DB.
   * - user_id / id : không bao giờ nhận từ client (tránh đăng bài hộ người khác)
   * - is_featured  : chỉ admin (Manage Featured Tips)
   */
  sanitizeWritePayload(data = {}, access) {
    const allowed = ['title', 'slug', 'content', 'thumbnail_url', 'status'];
    const payload = {};
    for (const key of allowed) {
      if (data[key] !== undefined) payload[key] = data[key];
    }

    // "Không có ảnh" phải luôn là NULL, không phải chuỗi rỗng. Người dùng xoá ô
    // Image URL sẽ gửi lên '' và nếu lưu nguyên thì cột có hai giá trị cùng
    // nghĩa - view phải kiểm tra cả hai và sớm muộn cũng sót một chỗ.
    if (payload.thumbnail_url !== undefined) {
      const url = String(payload.thumbnail_url).trim();
      payload.thumbnail_url = url === '' ? null : url;
    }

    if (access && access.isAdmin && data.is_featured !== undefined) {
      payload.is_featured = data.is_featured === true || data.is_featured === 'true';
    }

    return payload;
  }

  /**
   * Chốt chặn quyền ĐĂNG TIP.
   * Guest -> 401 để client biết cần đăng nhập.
   * Free Member -> 403 kèm lời mời nâng cấp.
   *
   * `canAuthor` do recipeService.resolveViewerAccess() tính từ giá gói, nên quy
   * tắc "phải có gói trả phí mới được đăng bài" chỉ tồn tại ở đúng một chỗ.
   */
  assertCanAuthor(access) {
    if (!access || !access.isAuthenticated) {
      throw httpError('You must be signed in to manage cooking tips.', 401);
    }
    if (!access.canAuthor) {
      throw httpError(
        'Publishing cooking tips is a members-only feature. Upgrade your plan to create, edit and delete tips.',
        403
      );
    }
  }

  // Lấy tip và kiểm tra người gọi có quyền sửa/xoá không.
  async getOwnedTip(id, access) {
    this.assertCanAuthor(access);

    const existing = await tipRepository.findById(id);
    if (!existing) throw httpError('Tip not found', 404);

    const isOwner = !!access.userId && existing.user_id === access.userId;
    if (!isOwner && !access.isAdmin) {
      // Không tiết lộ tip có tồn tại hay không với người không có quyền.
      throw httpError('You can only manage your own tips.', 403);
    }
    return existing;
  }

  // Chuẩn hoá danh mục gửi lên (mảng id hoặc một id đơn), loại trùng.
  normalizeCategories(data = {}) {
    if (data.categories === undefined && data.category_ids === undefined) return undefined;

    const raw = data.categories !== undefined ? data.categories : data.category_ids;
    const list = Array.isArray(raw) ? raw : [raw];
    return [...new Set(
      list.map(c => String(typeof c === 'object' && c !== null ? c.id : c).trim()).filter(Boolean)
    )];
  }

  // Ghi dữ liệu con trong CÙNG transaction với tip cha.
  async writeChildren(tipId, categories, transaction) {
    if (categories === undefined) return;
    // assertCategoriesExist dùng chung với Recipes: mọi category_id phải có
    // thật trong bảng categories, kiểm tra ngay trong transaction.
    await recipeService.assertCategoriesExist(categories, transaction);
    await tipRepository.replaceCategories(tipId, categories, transaction);
  }

  async create(data, access) {
    this.assertCanAuthor(access);

    const payload = this.sanitizeWritePayload(data, access);
    payload.user_id = access.userId; // luôn lấy từ phiên đăng nhập
    payload.slug = await this.buildUniqueSlug(data.slug, payload.title);
    const categories = this.normalizeCategories(data);

    // Tip cha và bảng nối danh mục nằm chung một transaction: hỏng bất kỳ bước
    // nào thì không có gì được lưu.
    const createdId = await tipRepository.runInTransaction(async (t) => {
      const created = await tipRepository.create(payload, t);
      await this.writeChildren(created.id, categories, t);
      return created.id;
    });

    return tipRepository.findById(createdId);
  }

  /**
   * THÔNG BÁO TỰ ĐỘNG khi ADMIN duyệt / gỡ tip của NGƯỜI KHÁC (Sprint 6).
   * Cùng quy tắc và cùng hàm dùng chung với recipeService.announceStatusChange -
   * hai module không viết hai đoạn logic giống nhau.
   */
  async announceStatusChange(existing, payload) {
    if (payload.status === undefined || payload.status === existing.status) return;

    const announcementService = require('./announcement.service');
    await announcementService.notifyContentReviewed({
      module: 'tip',
      approved: payload.status === Tip.STATUS.PUBLISHED,
      title: existing.title,
      ownerId: existing.user_id,
      sourceType: 'tip',
      sourceId: existing.id
    });
  }

  async update(id, data, access) {
    const existing = await this.getOwnedTip(id, access);
    const payload = this.sanitizeWritePayload(data, access);

    // Chỉ tính lại slug khi client thực sự đổi slug hoặc đổi tiêu đề.
    if (data.slug !== undefined || (payload.title && payload.title !== existing.title)) {
      payload.slug = await this.buildUniqueSlug(
        data.slug || payload.title || existing.title,
        payload.title || existing.title,
        existing.id
      );
    }

    const categories = this.normalizeCategories(data);

    await tipRepository.runInTransaction(async (t) => {
      if (Object.keys(payload).length > 0) {
        await tipRepository.update(id, payload, t);
      }
      await this.writeChildren(id, categories, t);
    });

    // Sau khi ghi thành công mới báo - không báo cho một thay đổi chưa lưu được.
    if (access && access.isAdmin && existing.user_id !== access.userId) {
      await this.announceStatusChange(existing, payload);
    }

    return tipRepository.findById(id);
  }

  // ==================================================================
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.2)
  // ==================================================================

  /**
   * Dịch quyền SẴN CÓ của Tips sang kết quả mà engine đọc được.
   *
   * KHÔNG thiết kế lại phân quyền: đây đúng là chuỗi kiểm tra của getOwnedTip,
   * giữ NGUYÊN thứ tự và NGUYÊN câu chữ, chỉ khác ở chỗ trả về kết quả thay vì
   * ném lỗi - vì engine cần một quyết định để ghi lại (Sprint A Quyết định 9).
   *
   * Thứ tự có ý nghĩa và được giữ đúng như cũ:
   *   chưa đăng nhập  -> 401 (ném thẳng: khách không có danh tính để ghi nhật ký)
   *   không đủ gói    -> 403 trước cả khi biết bài có tồn tại không
   *   không có bài    -> để engine trả 404 khi adapter.load không thấy
   *   không phải chủ  -> 403
   */
  async lifecyclePermission(id, access) {
    if (!access || !access.isAuthenticated) {
      throw httpError('You must be signed in to manage cooking tips.', 401);
    }

    const deny = reason => LifecyclePermission.deny(
      reason,
      access.isAdmin ? LifecycleEvent.ACTOR_ROLES.ADMIN : LifecycleEvent.ACTOR_ROLES.OWNER,
      access.userId || null
    );

    if (!access.canAuthor) {
      return deny('Publishing cooking tips is a members-only feature. '
        + 'Upgrade your plan to create, edit and delete tips.');
    }

    const existing = await tipRepository.findByIdIncludingDeleted(id);
    // Không tự trả 404 ở đây: adapter.load sẽ không thấy bài và engine trả 404,
    // nên chỉ có MỘT nơi quyết định thông điệp "không tìm thấy".
    if (existing) {
      const isOwner = !!access.userId && existing.user_id === access.userId;
      if (!isOwner && !access.isAdmin) {
        return deny('You can only manage your own tips.');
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
      adapter: tipLifecycleAdapter,
      strategy: tipLifecycleAdapter.strategy,
      source: access && access.isAdmin
        ? LifecycleEvent.SOURCES.ADMIN
        : LifecycleEvent.SOURCES.USER,
      ...extra
    });
  }

  /**
   * Xoá = CHUYỂN VÀO THÙNG RÁC.
   *
   * TEMPLATES.SIMPLE: không đếm ngược, không bước duyệt. Vẫn đi đúng bản đồ đã
   * đóng băng ở Phần 2 (active -> delete_approved -> trash), hai bước dùng chung
   * một context nên có cùng correlation_id.
   *
   * KHÁC HÀNH VI CŨ MỘT ĐIỂM, CÓ CHỦ Ý: trước đây deleteWithChildren xoá THẬT
   * các dòng `tip_categories` rồi mới xoá mềm bài - nghĩa là không bao giờ khôi
   * phục lại được danh mục. Nay bảng nối được giữ tới tận bước xoá vĩnh viễn.
   */
  async delete(id, access, options = {}) {
    const context = await this.lifecycleContext(id, access, options);

    await lifecycleEngine.transition({
      entityType: 'tip',
      entityId: id,
      event: LC_EVENTS.DELETE_APPROVED,
      toLifecycleState: LC_STATES.DELETE_APPROVED
    }, context);

    await lifecycleEngine.transition({
      entityType: 'tip',
      entityId: id,
      event: LC_EVENTS.MOVED_TO_TRASH,
      toLifecycleState: LC_STATES.TRASH
    }, context);

    return { id, deleted: true };
  }

  /** Khôi phục từ Thùng rác. Bài giữ nguyên trạng thái xuất bản cũ. */
  async restore(id, access, options = {}) {
    const context = await this.lifecycleContext(id, access, options);
    await lifecycleEngine.transition({
      entityType: 'tip',
      entityId: id,
      event: LC_EVENTS.RESTORED,
      toLifecycleState: LC_STATES.ACTIVE
    }, context);
    return { id, restored: true };
  }

  /** Xoá VĨNH VIỄN - xoá thật khỏi cơ sở dữ liệu, kèm bảng nối danh mục. */
  async purge(id, access, options = {}) {
    const context = await this.lifecycleContext(id, access, options);
    await lifecycleEngine.transition({
      entityType: 'tip',
      entityId: id,
      event: LC_EVENTS.PURGED,
      toLifecycleState: LC_STATES.PURGED
    }, context);
    return { id, purged: true };
  }

  /**
   * Thùng rác. Thành viên chỉ thấy bài CỦA MÌNH; admin thấy tất cả.
   * Phạm vi do SERVICE ép từ quyền người xem, không nhận từ query string -
   * cùng quy ước buildScope của chính module này.
   */
  async findTrash(access) {
    this.assertCanAuthor(access);
    const rows = await tipRepository.findByLifecycleState(
      LC_STATES.TRASH,
      { userId: access.isAdmin ? null : access.userId }
    );
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      slug: row.slug,
      status: row.status,
      ownerId: row.user_id,
      deletedAt: row.deleted_at,
      purgeAfter: row.purge_after
    }));
  }

  /** Nhật ký vòng đời của MỘT bài. Chủ bài hoặc admin. */
  async getTimeline(id, access) {
    const permission = await this.lifecyclePermission(id, access);
    if (!permission.allowed) throw httpError(permission.reason, 403);

    const events = await lifecycleEngine.getTimeline('tip', id);
    return events.map(e => ({
      event: e.event_type,
      label: LifecycleEvent.LABELS[e.event_type] || e.event_type,
      category: e.event_category,
      from: e.lifecycle_state_before,
      to: e.lifecycle_state_after,
      reason: e.reason,
      actorId: e.actor_id,
      actorRole: e.actor_role,
      at: e.created_at
    }));
  }

  // ------------------------------------------------------------------
  // 5. DỮ LIỆU CHO FORM, PROFILE & TRANG QUẢN TRỊ
  // ------------------------------------------------------------------

  // Lấy tip cho form Sửa: chỉ chủ sở hữu hoặc admin mới mở được.
  async getEditableTip(id, access) {
    return this.getOwnedTip(id, access);
  }

  // Profile > My Tips: chỉ tip của chính người dùng (kể cả bản nháp).
  async findMineForProfile(userId, access) {
    if (!userId) return [];
    const [rows, tipSettings] = await Promise.all([
      tipRepository.findByUser(userId),
      settingService.getTipSettings()
    ]);
    return Promise.all(rows.map(row => this.presentCard(row, access, tipSettings)));
  }

  /**
   * Danh sách cho Admin: thấy MỌI tip kể cả bản nháp của người khác. Vẫn đi qua
   * đúng findAll của repository nên bộ lọc / sắp xếp / phân trang dùng chung
   * một đường code với trang công khai.
   */
  async findAllForAdmin(filters = {}, access) {
    if (!access || !access.isAdmin) {
      throw httpError('Administrator access is required.', 403);
    }

    const scope = {};
    // Không set scope.status -> lấy tất cả trạng thái; có lọc thì theo lựa chọn.
    if (filters.status) scope.status = filters.status;
    if (filters.featured !== undefined && filters.featured !== '') {
      scope.isFeatured = filters.featured === true || filters.featured === 'true';
    }

    const tipSettings = await settingService.getTipSettings();
    const result = await tipRepository.findAll(
      {
        page: filters.page,
        limit: filters.limit || tipSettings.defaultPageSize,
        search: filters.search,
        category: filters.category,
        sort: filters.sort
      },
      scope
    );

    return {
      count: result.count,
      rows: await Promise.all(result.rows.map(row => this.presentCard(row, access, tipSettings)))
    };
  }
}

module.exports = new TipService();
