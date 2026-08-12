'use strict';

const crypto = require('crypto');
const faqRepository = require('../repositories/faq.repository');
const ruleRepository = require('../repositories/rule.repository');
const recipeService = require('./recipe.service');
const settingService = require('./setting.service');
// Epic 1, Sprint B Phần 3.1: xoá / lưu trữ / khôi phục / xoá vĩnh viễn đi qua
// nền tảng vòng đời dùng chung.
const lifecycleEngine = require('./lifecycleEngine.service');
const faqLifecycleAdapter = require('./faqLifecycle.adapter');
const { LifecycleContext, LifecyclePermission } = require('./lifecycleContext');
const { FAQ, FaqHelpfulVote, Rule, LifecycleEvent } = require('../models');

const LC_STATES = LifecycleEvent.LIFECYCLE_STATES;
const LC_EVENTS = LifecycleEvent.EVENTS;

/**
 * ==================================================================
 * FAQ (Sprint 8, Phần 2) - Help Center công khai
 * ==================================================================
 *
 * VỊ TRÍ TRONG HỆ THỐNG - ba thứ khác nhau, cố ý không gộp:
 *   Rules   giải thích CHÍNH SÁCH ("bạn phải làm gì").
 *   FAQ     giải thích THẮC MẮC THƯỜNG GẶP ("vì sao / làm thế nào").
 *   Support xử lý việc RIÊNG của từng người (Feedback / Contact).
 * Người dùng đọc FAQ trước; còn vướng thì mới đi tiếp sang Support Center.
 *
 * MA TRẬN QUYỀN
 *   Guest / Free / Premium / VIP : ĐỌC mọi mục đã xuất bản, bầu Helpful, gửi
 *                                  câu hỏi (qua Question Queue).
 *   Admin                        : quản lý toàn bộ, gồm cả bản nháp.
 *
 * TÍCH HỢP RULES - HAI CHIỀU, KHÔNG CHÉP NỘI DUNG:
 *   FAQ detail  -> "Related Rules": đọc thẳng bảng `rules` qua ruleRepository.
 *   Rule page   -> "Related FAQ"  : lọc faqs theo `related_rule_type`.
 * Chỉ có MỘT con trỏ (`related_rule_type`) nối hai bên; không một dòng nội dung
 * quy định nào được lưu lại ở bảng faqs.
 *
 * DÙNG LẠI, KHÔNG DỰNG MỚI
 *   Quyền: recipeService.resolveViewerAccess - đúng nguồn quyền chung mà mọi
 *   module khác đang dùng. Ở đây KHÔNG có phép tính vai trò nào của riêng FAQ.
 *
 * Hàng chờ câu hỏi nằm ở faqQuestion.service (cùng module, khác bảng, khác vòng
 * đời). Service đó gọi ngược sang đây khi chuyển một câu hỏi thành mục FAQ.
 */
class FaqService {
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
      const error = new Error('Only administrators can manage the FAQ.');
      error.status = 403;
      throw error;
    }
  }

  // ==================================================================
  // 1. DANH SÁCH LỰA CHỌN (view và validator dùng chung)
  // ==================================================================

  get categories() { return FAQ.CATEGORIES; }
  get categoryValues() { return FAQ.CATEGORY_VALUES; }
  get statusOptions() { return FAQ.STATUS_VALUES; }
  get statusLabels() { return FAQ.STATUS_LABELS; }
  get ruleTypes() { return Rule.TYPE_META; }

  get sortOptions() {
    return ['recent', 'oldest', 'popular', 'helpful', 'title'];
  }

  get bulkActions() {
    return ['publish', 'archive', 'delete'];
  }

  categoryLabel(value) {
    return FAQ.categoryLabel(value);
  }

  statusLabel(value) {
    return FAQ.STATUS_LABELS[value] || value;
  }

  normalizeText(value, max) {
    if (value === undefined || value === null) return null;
    const text = String(value).trim();
    if (!text) return null;
    return text.length > max ? text.slice(0, max) : text;
  }

  // ==================================================================
  // 2. TRÌNH BÀY
  // ==================================================================

  plain(row) {
    if (!row) return null;
    return typeof row.toJSON === 'function' ? row.toJSON() : row;
  }

  /**
   * Mã neo cho accordion và liên kết sâu.
   *
   * Sinh từ ID chứ không từ tiêu đề: tiêu đề đổi thì mọi liên kết đã chia sẻ sẽ
   * chết, còn ID thì không bao giờ đổi. Cùng cách làm với module Rules.
   */
  anchorOf(plain) {
    return `faq-${String(plain.id).replace(/[^a-zA-Z0-9]/g, '').slice(-12)}`;
  }

  /**
   * Tỷ lệ hữu ích. Trả null khi CHƯA CÓ phiếu nào - "0% hữu ích" và "chưa ai
   * đánh giá" là hai điều hoàn toàn khác nhau, và hiển thị 0% cho mục mới sẽ bôi
   * xấu nó một cách vô căn cứ.
   */
  helpfulPercentage(plain) {
    const yes = Number(plain.helpful_count) || 0;
    const no = Number(plain.not_helpful_count) || 0;
    const total = yes + no;
    if (!total) return null;
    return Math.round((yes / total) * 100);
  }

  /**
   * Dữ liệu NGƯỜI ĐỌC được nhìn thấy.
   *
   * Liệt kê từng trường được phép ra ngoài thay vì trải cả dòng rồi xoá bớt -
   * cùng nguyên tắc với presentForOwner của Feedback / Contact.
   */
  presentPublic(row) {
    const plain = this.plain(row);
    if (!plain) return null;

    return {
      id: plain.id,
      anchor: this.anchorOf(plain),
      title: plain.title,
      question: plain.question,
      answer: plain.answer,
      category: plain.category,
      categoryLabel: this.categoryLabel(plain.category),
      relatedRuleType: plain.related_rule_type || null,
      helpfulCount: Number(plain.helpful_count) || 0,
      notHelpfulCount: Number(plain.not_helpful_count) || 0,
      helpfulPercentage: this.helpfulPercentage(plain),
      viewCount: Number(plain.view_count) || 0,
      updatedAt: plain.updated_at,
      publishedAt: plain.published_at || null
    };
  }

  /** Dữ liệu khu QUẢN TRỊ - thêm trạng thái, nguồn gốc và người biên tập. */
  presentAdmin(row) {
    const plain = this.plain(row);
    if (!plain) return null;

    return {
      ...this.presentPublic(plain),
      status: plain.status,
      statusLabel: this.statusLabel(plain.status),
      isPublished: plain.status === FAQ.PUBLIC_STATUS,
      allowedNextStatuses: FAQ.STATUS_FLOW[plain.status] || [],
      sourceQuestionId: plain.source_question_id || null,
      // Cho biết mục này do hệ thống tự dựng từ Question Queue hay admin tự soạn.
      isAutoGenerated: !!plain.source_question_id,
      createdAt: plain.created_at,
      createdBy: plain.author ? plain.author.username : null,
      updatedBy: plain.editor ? plain.editor.username : null
    };
  }

  // ==================================================================
  // 3. TRANG CÔNG KHAI
  // ==================================================================

  /**
   * Dữ liệu cho /faq.
   *
   * PHẠM VI ÉP Ở SERVER: publishedOnly luôn bật. Bộ lọc của người đọc được
   * truyền xuống repository NHƯNG không bao giờ ghi đè được điều kiện này -
   * xem buildWhere.
   *
   * Bốn truy vấn chạy song song: danh sách chính, danh mục, phổ biến, mới cập
   * nhật. Chúng độc lập nên không có lý do gì để chờ nhau.
   */
  async getPublicIndex(filters = {}) {
    const { defaultPageSize } = await settingService.getFaqSettings();
    const search = this.normalizeText(filters.search, 120) || '';
    const category = this.normalizeText(filters.category, 100) || '';
    const page = Math.max(1, parseInt(filters.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(filters.limit, 10) || defaultPageSize));
    const sort = this.sortOptions.includes(filters.sort) ? filters.sort : 'recent';

    const scope = { publishedOnly: true };

    const [list, categories, popular, recent] = await Promise.all([
      faqRepository.findAll({ search, category, page, limit, sort }, scope),
      faqRepository.distinctCategories({ publishedOnly: true }),
      faqRepository.findTop({ order: 'popular', limit: 5 }),
      faqRepository.findTop({ order: 'recent', limit: 5 })
    ]);

    return {
      count: list.count,
      page,
      limit,
      totalPages: Math.ceil(list.count / limit) || 1,
      items: list.rows.map(r => this.presentPublic(r)),
      categories: categories.map(c => ({
        value: c.value,
        label: this.categoryLabel(c.value),
        total: c.total
      })),
      popular: popular.map(r => this.presentPublic(r)),
      recentlyUpdated: recent.map(r => this.presentPublic(r)),
      filters: { search, category, sort },
      // Để view phân biệt "chưa có FAQ nào" với "bộ lọc không khớp gì" - hai tình
      // huống cần hai câu trả lời khác nhau.
      isFiltered: !!(search || category)
    };
  }

  /**
   * Dữ liệu cho một mục FAQ: /faq/:id.
   *
   * `countView` chỉ bật ở lối vào TRANG, không bật ở API nội bộ - nếu không, mỗi
   * lần khu quản trị mở xem trước sẽ tự bơm lượt xem cho chính mục đó.
   */
  async getPublicDetail(id, { countView = false } = {}) {
    const row = await faqRepository.findPublishedById(id);
    if (!row) {
      const error = new Error('That FAQ could not be found.');
      error.status = 404;
      throw error;
    }

    if (countView) {
      // Không await kết quả đọc lại: lượt xem là số liệu phụ, không đáng để giữ
      // người đọc chờ thêm một vòng truy vấn.
      await faqRepository.incrementViews(id);
    }

    const [related, relatedRules] = await Promise.all([
      faqRepository.findRelated(row, 4),
      this.findRelatedRules(row)
    ]);

    return {
      faq: this.presentPublic(row),
      related: related.map(r => this.presentPublic(r)),
      relatedRules
    };
  }

  /**
   * "Related Rules" của một mục FAQ.
   *
   * ĐỌC THẲNG bảng `rules` - không chép nội dung quy định sang FAQ. Chỉ lấy quy
   * định ĐÃ XUẤT BẢN, và ưu tiên cùng danh mục trước khi nới ra cả nhóm.
   *
   * Trả về mảng rỗng khi mục FAQ chưa được gắn nhóm quy định nào - khối này sẽ
   * đơn giản không hiển thị, thay vì hiện một danh sách ngẫu nhiên.
   */
  async findRelatedRules(faqRow, limit = 4) {
    const plain = this.plain(faqRow);
    const ruleType = plain.related_rule_type;
    if (!ruleType) return [];

    const meta = Rule.metaFor(ruleType);

    // Bước 1: đúng nhóm VÀ đúng danh mục.
    const sameCategory = await ruleRepository.findAllForType(ruleType, {
      category: plain.category
    });

    let rows = sameCategory.slice(0, limit);

    // Bước 2: chưa đủ thì lấy thêm trong cùng nhóm.
    if (rows.length < limit) {
      const all = await ruleRepository.findAllForType(ruleType, {});
      const taken = new Set(rows.map(r => r.id));
      all.forEach(r => {
        if (rows.length < limit && !taken.has(r.id)) rows.push(r);
      });
    }

    return rows.map(r => {
      const p = this.plain(r);
      return {
        id: p.id,
        title: p.title,
        category: p.category,
        categoryLabel: Rule.categoryLabel(ruleType, p.category),
        ruleType,
        ruleTypeLabel: meta ? meta.label : ruleType,
        // Liên kết sâu tới đúng mục trên trang quy định - cùng cách sinh anchor
        // với module Rules, nên hai bên không lệch nhau.
        href: `/rules/${meta ? meta.slug : ruleType}#rule-${String(p.id).replace(/[^a-zA-Z0-9]/g, '').slice(-12)}`
      };
    });
  }

  /**
   * "Related FAQ" cho một TRANG QUY ĐỊNH - chiều ngược lại của tích hợp.
   *
   * Gọi từ rule.service khi dựng /rules/:slug. Chỉ trả mục đã xuất bản.
   */
  async findFaqsForRuleType(ruleType, limit = 5) {
    if (!ruleType) return [];
    const rows = await faqRepository.findTop({
      order: 'popular',
      limit,
      ruleType
    });
    return rows.map(r => {
      const p = this.presentPublic(r);
      return { ...p, href: `/faq/${p.id}` };
    });
  }

  // ==================================================================
  // 4. HELPFUL (thay cho rating)
  // ==================================================================

  /**
   * Ghi một phiếu Helpful.
   *
   * BA TÌNH HUỐNG, và cả ba đều phải giữ hai bộ đếm khớp với bảng phiếu:
   *   1. chưa bầu bao giờ   -> tạo phiếu, +1 cho phía tương ứng.
   *   2. bầu lại CÙNG lựa chọn -> không đổi gì, trả về nguyên trạng (bấm hai lần
   *      không được tính thành hai phiếu).
   *   3. ĐỔI Ý               -> cập nhật phiếu, +1 phía mới VÀ -1 phía cũ.
   * Bỏ sót trường hợp 3 sẽ khiến tổng số phiếu lớn dần lên mà không ai bầu thêm.
   *
   * Danh tính người bầu: tài khoản nếu đã đăng nhập, ngược lại là IP. Khách
   * không có tài khoản nên IP là thứ duy nhất còn lại.
   */
  async voteHelpful(id, helpful, { access = null, ipAddress = null } = {}) {
    const row = await faqRepository.findPublishedById(id);
    if (!row) {
      const error = new Error('That FAQ could not be found.');
      error.status = 404;
      throw error;
    }

    const voterKey = FaqHelpfulVote.voterKeyFor({
      userId: access && access.userId ? access.userId : null,
      ipAddress
    });

    if (!voterKey) {
      const error = new Error('We could not record your feedback. Please try again.');
      error.status = 400;
      throw error;
    }

    const value = helpful === true || helpful === 'true' || helpful === 1 || helpful === '1';
    const existing = await faqRepository.findVote(id, voterKey);

    if (!existing) {
      await faqRepository.createVote({
        id: `fhv-${crypto.randomUUID()}`,
        faq_id: id,
        user_id: access && access.userId ? access.userId : null,
        voter_key: voterKey,
        helpful: value
      });
      await faqRepository.adjustHelpfulCounts(id, {
        helpfulDelta: value ? 1 : 0,
        notHelpfulDelta: value ? 0 : 1
      });
    } else if (existing.helpful !== value) {
      await faqRepository.updateVote(existing.id, value);
      // Chuyển MỘT phiếu từ phía này sang phía kia - hai chiều phải đi cùng nhau.
      await faqRepository.adjustHelpfulCounts(id, {
        helpfulDelta: value ? 1 : -1,
        notHelpfulDelta: value ? -1 : 1
      });
    }
    // else: bầu lại đúng lựa chọn cũ -> không làm gì.

    const fresh = await faqRepository.findPublishedById(id);
    return {
      ...this.presentPublic(fresh),
      yourVote: value ? 'helpful' : 'not_helpful'
    };
  }

  /** Lựa chọn hiện tại của người đang xem - để giao diện tô sáng đúng nút. */
  async getViewerVote(id, { access = null, ipAddress = null } = {}) {
    const voterKey = FaqHelpfulVote.voterKeyFor({
      userId: access && access.userId ? access.userId : null,
      ipAddress
    });
    if (!voterKey) return null;

    const vote = await faqRepository.findVote(id, voterKey);
    if (!vote) return null;
    return vote.helpful ? 'helpful' : 'not_helpful';
  }

  // ==================================================================
  // 5. KHU QUẢN TRỊ - ĐỌC
  // ==================================================================

  async findAllForAdmin(filters, access) {
    this.assertIsAdmin(access);
    const result = await faqRepository.findAll(filters, {});
    return {
      count: result.count,
      rows: result.rows.map(row => this.presentAdmin(row))
    };
  }

  async getByIdForAdmin(id, access) {
    this.assertIsAdmin(access);
    const row = await faqRepository.findById(id);
    if (!row) {
      const error = new Error('FAQ not found.');
      error.status = 404;
      throw error;
    }
    return this.presentAdmin(row);
  }

  // ==================================================================
  // 6. KHU QUẢN TRỊ - GHI
  // ==================================================================

  /**
   * Kiểm tra và chuẩn hoá đầu vào.
   *
   * Đặt ở service chứ không ở validator vì đây là quy tắc NGHIỆP VỤ (danh mục
   * nào hợp lệ, nhóm quy định mặc định suy từ đâu). Validator chỉ lo kiểu và độ
   * dài.
   */
  buildPayload(data, { partial = false } = {}) {
    const payload = {};

    if (data.title !== undefined || !partial) {
      const title = this.normalizeText(data.title, 255);
      if (!title || title.length < 5) {
        const error = new Error('Please enter a title of at least 5 characters.');
        error.status = 400;
        throw error;
      }
      payload.title = title;
    }

    if (data.question !== undefined || !partial) {
      const question = this.normalizeText(data.question, 5000);
      if (!question || question.length < 10) {
        const error = new Error('Please enter a question of at least 10 characters.');
        error.status = 400;
        throw error;
      }
      payload.question = question;
    }

    // Câu trả lời được phép TRỐNG: bản nháp sinh tự động từ Question Queue chưa
    // có nội dung thật, và admin cũng cần lưu dở dang.
    if (data.answer !== undefined) {
      payload.answer = this.normalizeText(data.answer, 50000);
    }

    if (data.category !== undefined || !partial) {
      const category = this.normalizeText(data.category, 100) || 'general';
      payload.category = category;
      // Nhóm quy định suy từ danh mục khi admin không chỉ định - để "Related
      // Rules" có mặc định đúng mà không phải gán tay hai lần.
      if (data.relatedRuleType === undefined) {
        payload.related_rule_type = FAQ.ruleTypeForCategory(category);
      }
    }

    if (data.relatedRuleType !== undefined) {
      const value = this.normalizeText(data.relatedRuleType, 20);
      if (value && !Rule.TYPE_VALUES.includes(value)) {
        const error = new Error(
          `Related rule type must be one of: ${Rule.TYPE_VALUES.join(', ')}.`
        );
        error.status = 400;
        throw error;
      }
      payload.related_rule_type = value;
    }

    return payload;
  }

  async create(data, access) {
    this.assertIsAdmin(access);

    const payload = this.buildPayload(data, { partial: false });
    const publish = data.status === FAQ.STATUS.PUBLISHED;

    // Không cho xuất bản một mục chưa có câu trả lời - đó chính là thứ người đọc
    // vào để tìm.
    if (publish && !payload.answer) {
      const error = new Error('Add an answer before publishing this FAQ.');
      error.status = 400;
      throw error;
    }

    const created = await faqRepository.create({
      id: `faq-${crypto.randomUUID()}`,
      ...payload,
      status: publish ? FAQ.STATUS.PUBLISHED : FAQ.STATUS.DRAFT,
      published_at: publish ? new Date() : null,
      author_id: access.userId,
      updated_by: access.userId
    });

    return this.presentAdmin(await faqRepository.findById(created.id));
  }

  async update(id, data, access) {
    this.assertIsAdmin(access);

    const row = await faqRepository.findById(id);
    if (!row) {
      const error = new Error('FAQ not found.');
      error.status = 404;
      throw error;
    }

    const payload = this.buildPayload(data, { partial: true });
    const updated = await faqRepository.update(id, {
      ...payload,
      updated_by: access.userId
    });

    return this.presentAdmin(updated);
  }

  /**
   * Đổi trạng thái theo ĐÚNG luồng khai báo ở model.
   *
   * Publish / Unpublish / Hide / Archive đều đi qua đây - chúng là cùng một thao
   * tác với đích khác nhau, nên viết bốn hàm riêng sẽ là bốn bản sao của cùng
   * một đoạn kiểm tra.
   */
  async changeStatus(id, status, access) {
    this.assertIsAdmin(access);

    const row = await faqRepository.findById(id);
    if (!row) {
      const error = new Error('FAQ not found.');
      error.status = 404;
      throw error;
    }
    if (!FAQ.STATUS_VALUES.includes(status)) {
      const error = new Error('Unknown FAQ status.');
      error.status = 400;
      throw error;
    }
    if (row.status === status) return this.presentAdmin(row);

    const allowed = FAQ.STATUS_FLOW[row.status] || [];
    if (!allowed.includes(status)) {
      const error = new Error(
        `A FAQ cannot move from ${this.statusLabel(row.status)} to ${this.statusLabel(status)}.`
      );
      error.status = 409;
      throw error;
    }

    if (status === FAQ.STATUS.PUBLISHED && !row.answer) {
      const error = new Error('Add an answer before publishing this FAQ.');
      error.status = 400;
      throw error;
    }

    const patch = { status, updated_by: access.userId };
    // Ghi mốc xuất bản LẦN ĐẦU và giữ nguyên về sau, để "Recently Updated" và
    // "ngày đăng" không bị lẫn vào nhau mỗi lần gỡ xuống rồi đăng lại.
    if (status === FAQ.STATUS.PUBLISHED && !row.published_at) patch.published_at = new Date();

    const updated = await faqRepository.update(id, patch);
    return this.presentAdmin(updated);
  }

  // ==================================================================
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.1)
  // ==================================================================

  /**
   * Dịch quyền SẴN CÓ sang kết quả engine đọc được.
   * Không thiết kế lại phân quyền - xem chú thích cùng tên ở rule.service.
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
      reason: admin ? null : 'Only administrators can manage the FAQ.'
    });
  }

  lifecycleContext(access, extra = {}) {
    return new LifecycleContext({
      permission: this.lifecyclePermission(access),
      adapter: faqLifecycleAdapter,
      strategy: faqLifecycleAdapter.strategy,
      source: LifecycleEvent.SOURCES.ADMIN,
      ...extra
    });
  }

  /**
   * Xoá = CHUYỂN VÀO THÙNG RÁC (active -> delete_approved -> trash).
   * Xem chú thích đầy đủ ở ruleService.remove - hai module cùng nhóm A nên đi
   * đúng cùng một đường.
   */
  async remove(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);

    await lifecycleEngine.transition({
      entityType: 'faq',
      entityId: id,
      event: LC_EVENTS.DELETE_APPROVED,
      toLifecycleState: LC_STATES.DELETE_APPROVED
    }, context);

    await lifecycleEngine.transition({
      entityType: 'faq',
      entityId: id,
      event: LC_EVENTS.MOVED_TO_TRASH,
      toLifecycleState: LC_STATES.TRASH
    }, context);

    return { id, deleted: true };
  }

  /**
   * Lưu trữ - KHÁC xoá.
   *
   * Mục vẫn tồn tại, chỉ rời khỏi trang công khai. Adapter giữ cột `status`
   * khớp với trục vòng đời nên trang quản trị sẵn có không đổi hành vi.
   */
  async archive(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);
    await lifecycleEngine.transition({
      entityType: 'faq',
      entityId: id,
      event: LC_EVENTS.ARCHIVED,
      toLifecycleState: LC_STATES.ARCHIVED
    }, context);
    return { id, archived: true };
  }

  /** Khôi phục. Mục quay về BẢN NHÁP, không bao giờ tự lên trang công khai. */
  async restore(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);
    await lifecycleEngine.transition({
      entityType: 'faq',
      entityId: id,
      event: LC_EVENTS.RESTORED,
      toLifecycleState: LC_STATES.ACTIVE
    }, context);
    return { id, restored: true };
  }

  /** Xoá VĨNH VIỄN. Adapter chặn nếu Question Queue còn trỏ tới. */
  async purge(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);
    await lifecycleEngine.transition({
      entityType: 'faq',
      entityId: id,
      event: LC_EVENTS.PURGED,
      toLifecycleState: LC_STATES.PURGED
    }, context);
    return { id, purged: true };
  }

  async findTrash(access, { category = null } = {}) {
    this.assertIsAdmin(access);
    const rows = await faqRepository.findByLifecycleState(LC_STATES.TRASH, { category });
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      question: row.question,
      category: row.category,
      status: row.status,
      deletedAt: row.deleted_at,
      purgeAfter: row.purge_after
    }));
  }

  async getTimeline(id, access) {
    this.assertIsAdmin(access);
    const events = await lifecycleEngine.getTimeline('faq', id);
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

  async bulkAction(ids, action, access) {
    this.assertIsAdmin(access);

    const list = Array.isArray(ids) ? ids.filter(Boolean).map(String) : [];
    if (!list.length) {
      const error = new Error('Select at least one FAQ.');
      error.status = 400;
      throw error;
    }
    if (!this.bulkActions.includes(action)) {
      const error = new Error('Unknown bulk action.');
      error.status = 400;
      throw error;
    }

    /**
     * Xoá và Lưu trữ hàng loạt đi qua engine TỪNG MỤC.
     *
     * Chậm hơn một câu UPDATE, và cố ý: mỗi mục phải được adapter thẩm định
     * riêng (bản nháp tự động từ Question Queue phải bị chặn) và phải để lại
     * dấu vết riêng. Một mục bị chặn không làm hỏng cả lô.
     */
    if (action === 'delete' || action === 'archive') {
      const batchId = lifecycleEngine.newBatchId();
      const blocked = [];
      let affected = 0;

      for (const id of list) {
        try {
          if (action === 'delete') await this.remove(id, access, { batchId });
          else await this.archive(id, access, { batchId });
          affected += 1;
        } catch (error) {
          blocked.push({ id, reason: error.message });
        }
      }
      return { action, affected, blocked, batchId };
    }

    /**
     * Xuất bản hàng loạt BỎ QUA những mục chưa có câu trả lời.
     *
     * Cách khác là để cả lô hỏng vì một mục thiếu nội dung, hoặc tệ hơn là đăng
     * một mục rỗng lên trang công khai. Số bị bỏ qua được trả về để giao diện nói
     * rõ với admin thay vì im lặng.
     */
    const rows = await Promise.all(list.map(id => faqRepository.findById(id)));
    const publishable = rows
      .filter(r => r && r.answer && String(r.answer).trim())
      .map(r => r.id);
    const skipped = list.length - publishable.length;

    let affected = 0;
    if (publishable.length) {
      affected = await faqRepository.updateMany(publishable, {
        status: FAQ.STATUS.PUBLISHED,
        published_at: new Date(),
        updated_by: access.userId
      });
    }

    return { action, affected, skipped };
  }

  // ==================================================================
  // 7. THỐNG KÊ
  // ==================================================================

  /**
   * Số liệu cho các thẻ thống kê sẵn có - KHÔNG kèm thư viện biểu đồ nào.
   *
   * Phần hàng chờ câu hỏi do faqQuestion.service cung cấp; controller ghép hai
   * bên lại. Ở đây chỉ trả những gì thuộc về bảng `faqs`.
   */
  async getSummary(access) {
    this.assertIsAdmin(access);

    const [byStatus, mostHelpful, leastHelpful, mostViewed, recent] = await Promise.all([
      faqRepository.countByStatus(),
      faqRepository.rankByHelpfulness({ direction: 'DESC', minVotes: 1, limit: 5 }),
      faqRepository.rankByHelpfulness({ direction: 'ASC', minVotes: 1, limit: 5 }),
      faqRepository.findTop({ order: 'popular', limit: 5 }),
      faqRepository.findTop({ order: 'recent', limit: 5 })
    ]);

    const brief = rows => rows.map(r => {
      const p = this.presentPublic(r);
      return {
        id: p.id,
        title: p.title,
        helpfulCount: p.helpfulCount,
        notHelpfulCount: p.notHelpfulCount,
        helpfulPercentage: p.helpfulPercentage,
        viewCount: p.viewCount,
        updatedAt: p.updatedAt
      };
    });

    return {
      byStatus,
      total: Object.values(byStatus).reduce((sum, n) => sum + n, 0),
      published: byStatus[FAQ.STATUS.PUBLISHED] || 0,
      draft: byStatus[FAQ.STATUS.DRAFT] || 0,
      hidden: byStatus[FAQ.STATUS.HIDDEN] || 0,
      archived: byStatus[FAQ.STATUS.ARCHIVED] || 0,
      mostHelpful: brief(mostHelpful),
      leastHelpful: brief(leastHelpful),
      mostViewed: brief(mostViewed),
      recentlyUpdated: brief(recent)
    };
  }

  // ==================================================================
  // 8. ĐIỂM NỐI CHO QUESTION QUEUE
  // ==================================================================

  /**
   * Tạo một mục FAQ TỪ một câu hỏi trong hàng chờ.
   *
   * Gọi từ faqQuestion.service ở hai đường:
   *   - tự động, khi một nhóm câu hỏi chạm ngưỡng (auto = true);
   *   - thủ công, khi admin bấm "Convert to FAQ".
   *
   * LUÔN tạo ở trạng thái NHÁP. Đề bài nói rõ "No automatic publishing" - không
   * có tham số nào ở đây bật được chế độ đăng thẳng.
   */
  async createFromQuestion(question, { answer, authorId = null, auto = false }) {
    const category = question.category || 'general';

    const created = await faqRepository.create({
      id: `faq-${crypto.randomUUID()}`,
      title: this.normalizeText(question.title, 255),
      question: this.normalizeText(question.question, 5000),
      answer: this.normalizeText(answer, 50000),
      category,
      related_rule_type: FAQ.ruleTypeForCategory(category),
      status: FAQ.STATUS.DRAFT,
      published_at: null,
      source_question_id: question.id,
      // Bản tự động không có tác giả là người thật - để NULL thay vì gán bừa cho
      // một admin nào đó chưa từng chạm vào nội dung này.
      author_id: auto ? null : authorId,
      updated_by: auto ? null : authorId
    });

    return faqRepository.findById(created.id);
  }
}

module.exports = new FaqService();
