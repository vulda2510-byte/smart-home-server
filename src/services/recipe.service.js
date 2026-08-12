'use strict';
const recipeRepository = require('../repositories/recipe.repository');
const membershipRepository = require('../repositories/membership.repository');
const membershipService = require('./membership.service');
const settingService = require('./setting.service');
// Epic 1, Sprint B Phần 3.3: xoá / khôi phục / xoá vĩnh viễn đi qua nền tảng
// vòng đời dùng chung. Service không còn tự gọi deleteWithChildren nữa.
const lifecycleEngine = require('./lifecycleEngine.service');
const recipeLifecycleAdapter = require('./recipeLifecycle.adapter');
const { LifecycleContext, LifecyclePermission } = require('./lifecycleContext');
const { Recipe, LifecycleEvent } = require('../models');

const LC_STATES = LifecycleEvent.LIFECYCLE_STATES;
const LC_EVENTS = LifecycleEvent.EVENTS;

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Quyền của khách chưa đăng nhập. Đóng băng để không nhánh code nào sửa nhầm.
//
// planPrice là "chiều cao" của cấp thành viên, lấy từ membership_plans.price.
// Khách được xếp ngang gói rẻ nhất (0đ) vì theo ma trận quyền, Guest và Free
// Member xem được đúng những thứ giống nhau.
const GUEST_ACCESS = Object.freeze({
  isAuthenticated: false,
  isAdmin: false,
  planKey: 'guest',
  planName: 'Guest',
  planPrice: 0,
  canViewPremium: false,
  canAuthor: false,
  canSeeDrafts: false,
  userId: null
});

// Độ dài phần mô tả được phép hiển thị cho người chưa đủ quyền xem bài premium.
const TEASER_LENGTH = 160;

class RecipeService {
  // ------------------------------------------------------------------
  // 1. QUYỀN XEM - NGUỒN SỰ THẬT DUY NHẤT CHO CẢ MODULE RECIPES
  //
  // Cấp thành viên KHÔNG được tính lại ở đây mà lấy nguyên từ
  // membershipService.resolveMembership() - cùng resolver mà trang Membership,
  // Profile, Sidebar và authorize() đang dùng.
  //
  // MA TRẬN QUYỀN (Sprint 3):
  //   Guest / Free   : chỉ xem bài published không yêu cầu gói. KHÔNG được
  //                    tạo / sửa / xoá công thức.
  //   Premium        : xem bài yêu cầu gói có giá <= giá gói đang giữ.
  //                    Được tạo / sửa / xoá công thức của chính mình.
  //   VIP            : như Premium, và vì giá gói cao hơn nên tự động xem được
  //                    cả bài VIP-only - không cần thêm nhánh if nào.
  //   Admin          : toàn quyền với mọi công thức.
  //   Bản nháp       : chỉ chủ sở hữu và admin.
  //
  // Cấp bậc suy ra từ membership_plans.price nên thêm một gói mới vào DB là hệ
  // thống tự hiểu; không có danh sách 'free'/'premium'/'vip' nào trong code.
  // ------------------------------------------------------------------
  /**
   * @param {Object|null} dbUser Bản ghi User ĐÃ đọc từ DB, do
   *        auth.middleware.resolveAuthUser() cung cấp (một truy vấn cho cả
   *        request). Truyền null nghĩa là khách chưa đăng nhập.
   *
   * Vẫn phải là bản ghi từ DB chứ không phải payload JWT: role trong token có
   * thể đã cũ (bị hạ quyền sau khi token được phát hành).
   */
  async resolveViewerAccess(dbUser) {
    if (!dbUser || !dbUser.id) return GUEST_ACCESS;

    const isAdmin = String(dbUser.role || '').toLowerCase() === 'admin';

    // Admin là role hệ thống, không phải gói mua được -> không gọi resolver.
    // planPrice = Infinity để mọi phép so sánh cấp bậc đều tự động đúng.
    if (isAdmin) {
      return {
        isAuthenticated: true,
        isAdmin: true,
        planKey: 'admin',
        planName: 'Admin',
        planPrice: Number.POSITIVE_INFINITY,
        canViewPremium: true,
        canAuthor: true,
        canSeeDrafts: true,
        userId: dbUser.id
      };
    }

    const membership = await membershipService.resolveMembership(dbUser.id, {
      currentRole: dbUser.role
    });

    const planPrice = Number(membership.price) || 0;

    return {
      isAuthenticated: true,
      isAdmin: false,
      planKey: membership.planKey,
      planName: membership.planName,
      planPrice,
      // Có gói trả phí thì mới xem được nội dung yêu cầu gói...
      canViewPremium: planPrice > 0,
      // ...và cũng chính nhóm đó mới được đăng bài. Suy ra từ giá gói nên
      // không cần liệt kê tên gói nào trong code.
      canAuthor: planPrice > 0,
      canSeeDrafts: false,
      userId: dbUser.id
    };
  }

  // ------------------------------------------------------------------
  // 1b. THANG CẤP BẬC GÓI
  //
  // Đọc thẳng membership_plans (đã sắp xếp theo giá tăng dần) - cùng nguồn dữ
  // liệu với trang Membership. Đây KHÔNG phải hệ thống phân quyền thứ hai:
  // nó chỉ trả lời "gói nào rẻ hơn hoặc bằng gói đang giữ".
  // ------------------------------------------------------------------
  async getPlanLadder() {
    const plans = await membershipRepository.findAllPlans();
    return plans.map(p => ({
      id: p.id,
      key: String(p.name).trim().toLowerCase(),
      name: p.name,
      price: Number(p.price) || 0
    }));
  }

  // Gói mà người xem đủ quyền mở. Dùng cho cả WHERE của danh sách lẫn kiểm tra
  // ở trang chi tiết, nên hai nơi không thể lệch nhau.
  allowedPlanIds(ladder, access) {
    return ladder.filter(p => p.price <= access.planPrice).map(p => p.id);
  }

  // Gói trả phí rẻ nhất - mốc tối thiểu cho mọi nội dung "có thu phí".
  cheapestPaidTier(ladder) {
    return ladder.find(p => p.price > 0) || null;
  }

  /**
   * Gói mà một công thức đòi hỏi (null = ai cũng xem được).
   *
   * NGUYÊN TẮC FAIL-CLOSED: nếu dữ liệu mâu thuẫn thì chọn phương án HẠN CHẾ hơn.
   *  - required_plan_id trỏ tới gói không còn tồn tại -> vẫn coi là nội dung thu phí.
   *  - is_premium = 1 nhưng required_plan_id NULL (dữ liệu cũ, hoặc ai đó INSERT
   *    thẳng bằng SQL không qua service) -> coi như yêu cầu gói trả phí rẻ nhất,
   *    KHÔNG mặc định thành miễn phí.
   * Nhờ vậy một dòng dữ liệu lệch chuẩn không bao giờ làm lộ nội dung trả phí.
   */
  tierOfRecipe(ladder, recipe = {}) {
    const requiredPlanId = recipe.required_plan_id;

    if (requiredPlanId !== null && requiredPlanId !== undefined) {
      return ladder.find(p => String(p.id) === String(requiredPlanId))
        || this.cheapestPaidTier(ladder);
    }

    if (recipe.is_premium) return this.cheapestPaidTier(ladder);

    return null;
  }

  // Người xem có mở được công thức ở cấp này không.
  canViewTier(tier, access) {
    if (access.isAdmin) return true;
    if (!tier) return true; // không yêu cầu gói -> công khai
    return access.planPrice >= tier.price;
  }

  // Dựng phạm vi truy vấn bắt buộc từ quyền người xem. Đây là chốt chặn
  // server-side: mọi tham số status / is_premium gửi lên từ client đều bị
  // bỏ qua nếu người xem không đủ quyền.
  buildScope(access = GUEST_ACCESS, filters = {}, ladder = []) {
    const scope = {};

    if (access.canSeeDrafts) {
      // Admin xem được mọi trạng thái; chỉ lọc khi admin chủ động chọn.
      if (filters.status) scope.status = filters.status;
    } else if (access.userId) {
      // Thành viên: bài đã xuất bản + BẢN NHÁP CỦA CHÍNH MÌNH.
      // (Cùng quy ước với contestService.buildScope - Contests là bản tham chiếu.)
      scope.publishedOrOwnedBy = access.userId;
    } else {
      // Khách: chỉ bài đã xuất bản.
      scope.status = Recipe.STATUS.PUBLISHED;
    }

    // Chốt chặn cấp bậc ngay trong câu SQL: người xem chỉ thấy bài thuộc gói
    // mình đủ quyền (hoặc bài miễn phí). Admin bỏ qua bộ lọc này.
    if (!access.isAdmin) {
      scope.allowedPlanIds = this.allowedPlanIds(ladder, access);
      // Đi kèm quy tắc fail-closed của tierOfRecipe(): dòng is_premium = 1 mà
      // chưa có required_plan_id vẫn bị tính là nội dung thu phí.
      const cheapestPaid = this.cheapestPaidTier(ladder);
      scope.allowLegacyPremium = !!cheapestPaid && access.planPrice >= cheapestPaid.price;
      // Bài của chính mình không bị bộ lọc cấp gói loại ra - khớp với
      // applyDetailPolicy(), nơi chủ bài cũng đi qua được vòng kiểm tra cấp gói.
      if (access.userId) scope.ownerBypassTier = access.userId;
    }

    // Bộ lọc do người dùng chọn - chỉ được thu hẹp thêm, không nới quyền.
    if (filters.is_premium !== undefined && filters.is_premium !== '') {
      scope.isPremium = filters.is_premium === true || filters.is_premium === 'true';
    }

    return scope;
  }

  // Chuẩn hoá độ khó về đúng danh sách trong model (client gửi 'easy' -> 'Easy').
  normalizeDifficulty(value) {
    if (!value) return '';
    const match = Recipe.DIFFICULTY.find(
      d => d.toLowerCase() === String(value).trim().toLowerCase()
    );
    return match || '';
  }

  get difficultyOptions() {
    return Recipe.DIFFICULTY;
  }

  get statusOptions() {
    return Object.values(Recipe.STATUS);
  }

  async getCategories() {
    return recipeRepository.findAllCategories();
  }

  // ------------------------------------------------------------------
  // 2. DANH SÁCH & TÌM KIẾM (dùng chung một đường dẫn code)
  // ------------------------------------------------------------------
  async findAllForViewer(filters = {}, access = GUEST_ACCESS) {
    const ladder = await this.getPlanLadder();
    const scope = this.buildScope(access, filters, ladder);
    const recipeSettings = await settingService.getRecipeSettings();

    const result = await recipeRepository.findAll(
      {
        page: filters.page,
        limit: filters.limit || recipeSettings.defaultPageSize,
        search: filters.search,
        category: filters.category,
        difficulty: this.normalizeDifficulty(filters.difficulty),
        sort: filters.sort
      },
      scope
    );

    return {
      count: result.count,
      rows: result.rows.map(row => this.presentCard(row, access, ladder))
    };
  }

  // Dữ liệu một thẻ recipe ngoài danh sách. Không bao giờ chứa nguyên liệu
  // hay các bước nấu, nên thẻ premium hiển thị được mà không lộ nội dung.
  presentCard(recipe, access = GUEST_ACCESS, ladder = []) {
    const plain = typeof recipe.toJSON === 'function' ? recipe.toJSON() : recipe;
    const isOwner = !!access.userId && plain.user_id === access.userId;
    const tier = this.tierOfRecipe(ladder, plain);
    const locked = !this.canViewTier(tier, access) && !isOwner;

    return {
      id: plain.id,
      title: plain.title,
      slug: plain.slug,
      description: plain.description || '',
      thumbnail_url: plain.thumbnail_url,
      difficulty: plain.difficulty,
      prep_time_minutes: plain.prep_time_minutes,
      cook_time_minutes: plain.cook_time_minutes,
      servings: plain.servings,
      status: plain.status,
      is_premium: !!plain.is_premium,
      is_featured: !!plain.is_featured,
      required_plan_id: plain.required_plan_id ?? null,
      // Nhãn cấp bậc cho View: "FREE" / "PREMIUM" / "VIP" - tên lấy từ
      // membership_plans nên thêm gói mới là giao diện tự hiển thị đúng.
      tierKey: tier ? tier.key : 'free',
      tierName: tier ? tier.name : 'Free',
      categories: plain.categories || [],
      author: plain.author || null,
      created_at: plain.created_at,
      updated_at: plain.updated_at,
      // Cờ cho View: hiện ổ khoá + lời mời nâng cấp thay vì nội dung.
      locked,
      isOwner,
      // Cờ cho View: có hiện nút Sửa / Xoá trên thẻ hay không.
      // Cùng tên và cùng ý nghĩa với tipService.presentCard và
      // contestService.presentCard, nên ba module dùng chung một cách vẽ thẻ.
      canManage: isOwner || !!access.isAdmin,
      isDraft: plain.status !== Recipe.STATUS.PUBLISHED
    };
  }

  // ------------------------------------------------------------------
  // 3. CHI TIẾT - áp dụng chính sách rồi mới trả dữ liệu
  //
  // Trả về { state: 'not_found' | 'locked' | 'ok' } để controller quyết định
  // mã HTTP, thay vì để lộ sự tồn tại của bản nháp qua thông báo lỗi.
  // ------------------------------------------------------------------
  applyDetailPolicy(recipe, access = GUEST_ACCESS, ladder = []) {
    if (!recipe) return { state: 'not_found' };

    const isOwner = !!access.userId && recipe.user_id === access.userId;

    // Bản nháp không bao giờ lộ ra ngoài: coi như không tồn tại.
    if (recipe.status !== Recipe.STATUS.PUBLISHED && !isOwner && !access.isAdmin) {
      return { state: 'not_found' };
    }

    // Chưa đủ cấp gói -> chỉ trả phần mồi (teaser) kèm tên gói cần nâng lên.
    const tier = this.tierOfRecipe(ladder, recipe);
    if (!this.canViewTier(tier, access) && !isOwner) {
      return { state: 'locked', teaser: this.presentTeaser(recipe, tier) };
    }

    return { state: 'ok', recipe };
  }

  // Phần thông tin duy nhất được phép hiển thị cho người chưa đủ quyền:
  // đủ để biết bài viết nói về gì, KHÔNG có nguyên liệu, các bước hay ảnh chi tiết.
  presentTeaser(recipe, tier = null) {
    const plain = typeof recipe.toJSON === 'function' ? recipe.toJSON() : recipe;
    const description = plain.description || '';
    return {
      id: plain.id,
      title: plain.title,
      slug: plain.slug,
      thumbnail_url: plain.thumbnail_url,
      difficulty: plain.difficulty,
      prep_time_minutes: plain.prep_time_minutes,
      cook_time_minutes: plain.cook_time_minutes,
      servings: plain.servings,
      is_premium: true,
      required_plan_id: plain.required_plan_id ?? null,
      // View dùng để nói rõ "cần gói VIP" thay vì chỉ "cần thành viên".
      tierKey: tier ? tier.key : 'premium',
      tierName: tier ? tier.name : 'Premium',
      categories: plain.categories || [],
      author: plain.author || null,
      description:
        description.length > TEASER_LENGTH
          ? `${description.slice(0, TEASER_LENGTH).trimEnd()}…`
          : description
    };
  }

  async findByIdForViewer(id, access = GUEST_ACCESS) {
    const [recipe, ladder] = await Promise.all([
      recipeRepository.findById(id),
      this.getPlanLadder()
    ]);
    return this.applyDetailPolicy(recipe, access, ladder);
  }

  async findBySlugForViewer(slug, access = GUEST_ACCESS) {
    const [recipe, ladder] = await Promise.all([
      recipeRepository.findBySlug(slug),
      this.getPlanLadder()
    ]);
    return this.applyDetailPolicy(recipe, access, ladder);
  }

  // ------------------------------------------------------------------
  // 4. CRUD - kiểm tra quyền sở hữu
  // ------------------------------------------------------------------

  // Tạo slug từ tiêu đề khi client không gửi lên, và bảo đảm không trùng.
  slugify(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // bỏ dấu tiếng Việt
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 200);
  }

  async buildUniqueSlug(desiredSlug, title, currentId = null) {
    const base = this.slugify(desiredSlug || title) || 'recipe';
    let candidate = base;
    let counter = 2;

    // Nối hậu tố -2, -3... cho tới khi không còn đụng bản ghi khác.
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const existing = await recipeRepository.findIdBySlug(candidate);
      if (!existing || (currentId && existing.id === currentId)) return candidate;
      candidate = `${base}-${counter++}`;
    }
  }

  /**
   * Lọc payload trước khi ghi DB.
   * - user_id / id : không bao giờ nhận từ client (tránh tạo bài hộ người khác)
   * - is_premium   : chỉ admin được đặt (yêu cầu đề bài: admin đánh dấu bài
   *                  free hay chỉ dành cho thành viên)
   * - is_featured  : chỉ admin
   */
  sanitizeWritePayload(data = {}, access = GUEST_ACCESS) {
    const allowed = [
      'title', 'slug', 'description', 'prep_time_minutes', 'cook_time_minutes',
      'servings', 'difficulty', 'status', 'thumbnail_url'
    ];
    const payload = {};
    for (const key of allowed) {
      if (data[key] !== undefined) payload[key] = data[key];
    }

    if (payload.difficulty) {
      payload.difficulty = this.normalizeDifficulty(payload.difficulty) || payload.difficulty;
    }

    if (access.isAdmin) {
      if (data.is_featured !== undefined) {
        payload.is_featured = data.is_featured === true || data.is_featured === 'true';
      }

      // Cấp truy cập: required_plan_id là nguồn sự thật.
      // Vẫn nhận is_premium để tương thích với client cũ (nút "Mark as Premium"):
      // true -> gói trả phí rẻ nhất, false -> miễn phí.
      if (data.required_plan_id !== undefined) {
        payload.required_plan_id =
          data.required_plan_id === null || data.required_plan_id === ''
            ? null
            : Number(data.required_plan_id);
      } else if (data.is_premium !== undefined) {
        payload.__premiumFlag = data.is_premium === true || data.is_premium === 'true';
      }
    }

    return payload;
  }

  /**
   * Chuyển ý định về cấp truy cập thành required_plan_id THẬT rồi đồng bộ
   * is_premium. Đây là NƠI DUY NHẤT ghi hai cột này, nên chúng không thể lệch nhau.
   */
  async applyTierPayload(payload, ladder) {
    // Dạng cũ: is_premium = true -> gói trả phí rẻ nhất hiện có trong DB.
    if (payload.__premiumFlag !== undefined) {
      const cheapestPaid = ladder.find(p => p.price > 0);
      payload.required_plan_id = payload.__premiumFlag && cheapestPaid ? cheapestPaid.id : null;
      delete payload.__premiumFlag;
    }

    if (payload.required_plan_id !== undefined) {
      if (payload.required_plan_id !== null) {
        // Tra cứu thẳng theo id (KHÔNG dùng tierOfRecipe): ở đây admin đang chỉ
        // định gói, nên id sai phải báo lỗi rõ ràng thay vì âm thầm thay bằng gói khác.
        const tier = ladder.find(p => String(p.id) === String(payload.required_plan_id));
        if (!tier) throw httpError('The selected membership tier does not exist.', 400);
        // Gói giá 0 không phải là hạn chế -> quy về công thức miễn phí.
        payload.required_plan_id = tier.price > 0 ? tier.id : null;
      }
      payload.is_premium = payload.required_plan_id !== null;
    }

    return payload;
  }

  /**
   * Chốt chặn quyền ĐĂNG BÀI (ma trận Sprint 3).
   * Guest -> 401 để client biết cần đăng nhập.
   * Free Member -> 403 kèm lời mời nâng cấp.
   */
  assertCanAuthor(access) {
    if (!access || !access.isAuthenticated) {
      throw httpError('You must be signed in to manage recipes.', 401);
    }
    if (!access.canAuthor) {
      throw httpError(
        'Publishing recipes is a members-only feature. Upgrade your plan to create, edit and delete recipes.',
        403
      );
    }
  }

  // Lấy recipe và kiểm tra người gọi có quyền sửa/xoá không.
  async getOwnedRecipe(id, access) {
    this.assertCanAuthor(access);

    const existing = await recipeRepository.findById(id);
    if (!existing) throw httpError('Recipe not found', 404);

    const isOwner = !!access.userId && existing.user_id === access.userId;
    if (!isOwner && !access.isAdmin) {
      // Không tiết lộ recipe có tồn tại hay không với người không có quyền.
      throw httpError('You can only manage your own recipes.', 403);
    }
    return existing;
  }

  // ------------------------------------------------------------------
  // 4b. CHUẨN HOÁ DỮ LIỆU CON
  //
  // Validator đã chặn dữ liệu sai kiểu; ở đây chỉ dọn dẹp và bổ sung slug.
  // Trả về `undefined` khi client KHÔNG gửi khoá đó lên - để update từng phần
  // (vd chỉ đổi tiêu đề) không vô tình xoá sạch nguyên liệu đang có.
  // ------------------------------------------------------------------
  normalizeNested(data = {}) {
    const nested = {};

    if (data.ingredients !== undefined) {
      nested.ingredients = (data.ingredients || [])
        .filter(i => i && String(i.name || '').trim())
        .map(i => ({
          name: String(i.name).trim(),
          slug: this.slugify(i.name),
          quantity: Number(i.quantity),
          unit: String(i.unit).trim(),
          note: i.note ? String(i.note).trim() : null
        }));
    }

    if (data.steps !== undefined) {
      nested.steps = (data.steps || [])
        .filter(s => s && String(s.instruction || '').trim())
        .map(s => ({
          title: s.title ? String(s.title).trim() : null,
          instruction: String(s.instruction).trim(),
          image_url: s.image_url ? String(s.image_url).trim() : null
        }));
    }

    if (data.images !== undefined) {
      nested.images = (data.images || [])
        .filter(img => img && String(img.image_url || '').trim())
        .map(img => ({
          image_url: String(img.image_url).trim(),
          alt_text: img.alt_text ? String(img.alt_text).trim() : null
        }));
    }

    if (data.tags !== undefined) {
      // Tag có thể gửi dạng chuỗi "gà, nướng" hoặc mảng - gộp về một dạng và
      // loại trùng theo slug để không tạo 2 tag giống nhau.
      const raw = Array.isArray(data.tags)
        ? data.tags
        : String(data.tags || '').split(',');
      const seen = new Set();
      nested.tags = [];
      for (const entry of raw) {
        const name = String(typeof entry === 'object' ? entry.name : entry).trim();
        if (!name) continue;
        const slug = this.slugify(name);
        if (!slug || seen.has(slug)) continue;
        seen.add(slug);
        nested.tags.push({ name, slug });
      }
    }

    if (data.categories !== undefined || data.category_ids !== undefined) {
      const raw = data.categories !== undefined ? data.categories : data.category_ids;
      const list = Array.isArray(raw) ? raw : [raw];
      nested.categories = [...new Set(
        list.map(c => String(typeof c === 'object' ? c.id : c).trim()).filter(Boolean)
      )];
    }

    return nested;
  }

  // Mọi category_id phải tồn tại thật trong bảng categories.
  async assertCategoriesExist(categoryIds, transaction) {
    if (!categoryIds || categoryIds.length === 0) return;
    const found = await recipeRepository.findCategoriesByIds(categoryIds, transaction);
    if (found.length !== categoryIds.length) {
      throw httpError('One or more selected categories do not exist.', 400);
    }
  }

  // Ghi toàn bộ dữ liệu con trong CÙNG transaction với recipe cha.
  async writeChildren(recipeId, nested, transaction) {
    if (nested.categories !== undefined) {
      await this.assertCategoriesExist(nested.categories, transaction);
      await recipeRepository.replaceCategories(recipeId, nested.categories, transaction);
    }
    if (nested.ingredients !== undefined) {
      await recipeRepository.replaceIngredients(recipeId, nested.ingredients, transaction);
    }
    if (nested.steps !== undefined) {
      await recipeRepository.replaceSteps(recipeId, nested.steps, transaction);
    }
    if (nested.images !== undefined) {
      await recipeRepository.replaceImages(recipeId, nested.images, transaction);
    }
    if (nested.tags !== undefined) {
      await recipeRepository.replaceTags(recipeId, nested.tags, transaction);
    }
  }

  async create(data, access) {
    this.assertCanAuthor(access);

    const ladder = await this.getPlanLadder();
    const payload = await this.applyTierPayload(
      this.sanitizeWritePayload(data, access),
      ladder
    );
    payload.user_id = access.userId; // luôn lấy từ phiên đăng nhập
    payload.slug = await this.buildUniqueSlug(data.slug, payload.title);
    const nested = this.normalizeNested(data);

    // Recipe cha và toàn bộ dữ liệu con nằm chung một transaction: hỏng bất kỳ
    // bước nào thì không có gì được lưu, tránh recipe rỗng không có nguyên liệu.
    const createdId = await recipeRepository.runInTransaction(async (t) => {
      const created = await recipeRepository.create(payload, t);
      await this.writeChildren(created.id, nested, t);
      return created.id;
    });

    return recipeRepository.findById(createdId);
  }

  /**
   * THÔNG BÁO TỰ ĐỘNG khi ADMIN duyệt / gỡ công thức của NGƯỜI KHÁC (Sprint 6).
   *
   * Chỉ bắn khi cả ba điều kiện đúng: người thao tác là admin, chủ sở hữu là
   * người khác, và trạng thái xuất bản THỰC SỰ đổi. Tác giả tự sửa bài của mình
   * thì không tự nhận thông báo.
   *
   * Gọi qua announcementService.notifyContentReviewed - module này KHÔNG tự
   * chạm vào bảng announcements và không bao giờ vỡ vì thông báo lỗi (hàm emit
   * nuốt lỗi bên trong).
   */
  async announceStatusChange(existing, payload) {
    if (payload.status === undefined || payload.status === existing.status) return;

    const announcementService = require('./announcement.service');
    await announcementService.notifyContentReviewed({
      module: 'recipe',
      approved: payload.status === Recipe.STATUS.PUBLISHED,
      title: existing.title,
      ownerId: existing.user_id,
      sourceType: 'recipe',
      sourceId: existing.id
    });
  }

  async update(id, data, access) {
    const existing = await this.getOwnedRecipe(id, access);
    const ladder = await this.getPlanLadder();
    const payload = await this.applyTierPayload(
      this.sanitizeWritePayload(data, access),
      ladder
    );

    // Chỉ tính lại slug khi client thực sự muốn đổi slug hoặc đổi tiêu đề.
    if (data.slug !== undefined || (payload.title && payload.title !== existing.title)) {
      payload.slug = await this.buildUniqueSlug(
        data.slug || payload.title || existing.title,
        payload.title || existing.title,
        existing.id
      );
    }

    const nested = this.normalizeNested(data);

    await recipeRepository.runInTransaction(async (t) => {
      if (Object.keys(payload).length > 0) {
        await recipeRepository.update(id, payload, t);
      }
      await this.writeChildren(id, nested, t);
    });

    // Sau khi ghi thành công mới báo - không báo cho một thay đổi chưa lưu được.
    if (access && access.isAdmin && existing.user_id !== access.userId) {
      await this.announceStatusChange(existing, payload);
    }

    return recipeRepository.findById(id);
  }

  // ==================================================================
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.3)
  // ==================================================================

  /**
   * Dịch quyền SẴN CÓ của Recipes sang kết quả mà engine đọc được.
   *
   * KHÔNG thiết kế lại phân quyền: đây đúng chuỗi kiểm tra của getOwnedRecipe,
   * giữ NGUYÊN thứ tự và NGUYÊN câu chữ, chỉ khác ở chỗ trả về quyết định thay
   * vì ném lỗi - engine cần một kết quả để ghi lại (Sprint A Quyết định 9).
   */
  async lifecyclePermission(id, access) {
    if (!access || !access.isAuthenticated) {
      throw httpError('You must be signed in to manage recipes.', 401);
    }

    const deny = reason => LifecyclePermission.deny(
      reason,
      access.isAdmin ? LifecycleEvent.ACTOR_ROLES.ADMIN : LifecycleEvent.ACTOR_ROLES.OWNER,
      access.userId || null
    );

    if (!access.canAuthor) {
      return deny('Publishing recipes is a members-only feature. '
        + 'Upgrade your plan to create, edit and delete recipes.');
    }

    const existing = await recipeRepository.findByIdIncludingDeleted(id);
    // Không tự trả 404: adapter.load không thấy thì engine trả 404, nên chỉ có
    // MỘT nơi quyết định thông điệp "không tìm thấy".
    if (existing) {
      const isOwner = !!access.userId && existing.user_id === access.userId;
      if (!isOwner && !access.isAdmin) {
        return deny('You can only manage your own recipes.');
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
      adapter: recipeLifecycleAdapter,
      strategy: recipeLifecycleAdapter.strategy,
      source: access && access.isAdmin
        ? LifecycleEvent.SOURCES.ADMIN
        : LifecycleEvent.SOURCES.USER,
      ...extra
    });
  }

  /**
   * Xoá = CHUYỂN VÀO THÙNG RÁC.
   *
   * KHÁC HÀNH VI CŨ, CÓ CHỦ Ý: deleteWithChildren trước đây xoá THẬT các dòng
   * recipe_ingredients / recipe_tags / recipe_categories (ba bảng này không
   * paranoid) rồi mới xoá mềm công thức - nghĩa là không bao giờ khôi phục lại
   * được nguyên liệu, thẻ và danh mục. Nay không bảng con nào bị đụng tới cho
   * tới bước xoá vĩnh viễn.
   */
  async delete(id, access, options = {}) {
    const context = await this.lifecycleContext(id, access, options);

    await lifecycleEngine.transition({
      entityType: 'recipe',
      entityId: id,
      event: LC_EVENTS.DELETE_APPROVED,
      toLifecycleState: LC_STATES.DELETE_APPROVED
    }, context);

    await lifecycleEngine.transition({
      entityType: 'recipe',
      entityId: id,
      event: LC_EVENTS.MOVED_TO_TRASH,
      toLifecycleState: LC_STATES.TRASH
    }, context);

    return { id, deleted: true };
  }

  /** Khôi phục từ Thùng rác, kèm nguyên vẹn mọi dữ liệu con. */
  async restore(id, access, options = {}) {
    const context = await this.lifecycleContext(id, access, options);
    await lifecycleEngine.transition({
      entityType: 'recipe',
      entityId: id,
      event: LC_EVENTS.RESTORED,
      toLifecycleState: LC_STATES.ACTIVE
    }, context);
    return { id, restored: true };
  }

  /** Xoá VĨNH VIỄN - kéo theo bảng con (CASCADE) và bình luận / lượt thích. */
  async purge(id, access, options = {}) {
    const context = await this.lifecycleContext(id, access, options);
    await lifecycleEngine.transition({
      entityType: 'recipe',
      entityId: id,
      event: LC_EVENTS.PURGED,
      toLifecycleState: LC_STATES.PURGED
    }, context);
    return { id, purged: true };
  }

  /**
   * Thùng rác. Thành viên chỉ thấy công thức CỦA MÌNH; admin thấy tất cả.
   * Phạm vi do SERVICE ép từ quyền người xem, không nhận từ query string.
   */
  async findTrash(access) {
    this.assertCanAuthor(access);
    const rows = await recipeRepository.findByLifecycleState(
      LC_STATES.TRASH,
      { userId: access.isAdmin ? null : access.userId }
    );
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      slug: row.slug,
      status: row.status,
      isPremium: !!row.is_premium,
      ownerId: row.user_id,
      deletedAt: row.deleted_at,
      purgeAfter: row.purge_after
    }));
  }

  /** Nhật ký vòng đời của MỘT công thức. Chủ bài hoặc admin. */
  async getTimeline(id, access) {
    const permission = await this.lifecyclePermission(id, access);
    if (!permission.allowed) throw httpError(permission.reason, 403);

    const events = await lifecycleEngine.getTimeline('recipe', id);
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
  // 4c. DỮ LIỆU CHO FORM & TRANG QUẢN TRỊ
  // ------------------------------------------------------------------

  // Lấy recipe cho form Sửa: chỉ chủ sở hữu hoặc admin mới mở được.
  async getEditableRecipe(id, access) {
    return this.getOwnedRecipe(id, access);
  }

  /**
   * Profile > My Recipes: chỉ công thức của chính người dùng (kể cả bản nháp).
   *
   * Trước đây trang Profile tự truy vấn model Recipe qua profile.repository,
   * tức là module Recipes có HAI đường đọc dữ liệu khác nhau: thẻ trong Profile
   * không có tierName / locked / canManage như thẻ ở mọi nơi khác. Nay dùng
   * chung presentCard với trang công khai và trang quản trị - đúng cách
   * tipService.findMineForProfile và contestService.findMineForProfile đang làm.
   */
  async findMineForProfile(userId, access = GUEST_ACCESS) {
    if (!userId) return [];
    const [rows, ladder] = await Promise.all([
      recipeRepository.findByUser(userId),
      this.getPlanLadder()
    ]);
    return rows.map(row => this.presentCard(row, access, ladder));
  }

  /**
   * Profile > Saved Recipes.
   *
   * Đi qua repository của Recipes để danh sách và BỘ ĐẾM dùng chung đúng một
   * truy vấn - trước đây trang đếm số dòng saved_recipes nhưng lại hiển thị
   * danh sách đã loại bỏ công thức bị xoá mềm, nên hai con số lệch nhau.
   */
  async findSavedForProfile(userId, access = GUEST_ACCESS) {
    if (!userId) return [];
    const [rows, ladder] = await Promise.all([
      recipeRepository.findSavedByUser(userId),
      this.getPlanLadder()
    ]);
    return rows.map(row => this.presentCard(row, access, ladder));
  }

  /**
   * Danh sách cho Admin Dashboard: thấy MỌI recipe, kể cả bản nháp và bài
   * premium của người khác. Vẫn đi qua đúng findAll của repository nên bộ lọc,
   * sắp xếp và phân trang dùng chung một đường code với trang công khai.
   */
  async findAllForAdmin(filters = {}, access = GUEST_ACCESS) {
    if (!access.isAdmin) {
      throw httpError('Administrator access is required.', 403);
    }

    const ladder = await this.getPlanLadder();
    const recipeSettings = await settingService.getRecipeSettings();

    const scope = {};
    // Không set scope.status -> lấy tất cả trạng thái; có lọc thì theo lựa chọn.
    if (filters.status) scope.status = filters.status;
    if (filters.is_premium !== undefined && filters.is_premium !== '') {
      scope.isPremium = filters.is_premium === true || filters.is_premium === 'true';
    }
    // Lọc theo đúng một cấp gói (Free / Premium / VIP) trên trang quản trị.
    if (filters.required_plan_id !== undefined && filters.required_plan_id !== '') {
      scope.requiredPlanId = filters.required_plan_id === 'none'
        ? null
        : Number(filters.required_plan_id);
    }

    const result = await recipeRepository.findAll(
      {
        page: filters.page,
        limit: filters.limit || recipeSettings.defaultPageSize,
        search: filters.search,
        category: filters.category,
        difficulty: this.normalizeDifficulty(filters.difficulty),
        sort: filters.sort
      },
      scope
    );

    return {
      count: result.count,
      rows: result.rows.map(row => this.presentCard(row, access, ladder))
    };
  }

  // Danh sách gói cho form / bộ lọc quản trị (đọc từ membership_plans).
  async getTierOptions() {
    return this.getPlanLadder();
  }

  // Dùng cho luồng lưu/bỏ lưu: chỉ được lưu recipe mà mình thực sự xem được.
  async findSavableRecipe(id, access) {
    const result = await this.findByIdForViewer(id, access);
    if (result.state === 'not_found') throw httpError('Recipe not found', 404);
    if (result.state === 'locked') {
      throw httpError(
        `Upgrade to ${result.teaser.tierName} to save this recipe.`,
        403
      );
    }
    return result.recipe;
  }
}

module.exports = new RecipeService();
