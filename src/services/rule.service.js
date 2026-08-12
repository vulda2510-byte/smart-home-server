'use strict';

const crypto = require('crypto');
const ruleRepository = require('../repositories/rule.repository');
const recipeService = require('./recipe.service');
const settingService = require('./setting.service');
// Epic 1, Sprint B Phần 3.1: xoá / khôi phục / xoá vĩnh viễn đi qua nền tảng
// vòng đời dùng chung. Service không còn tự gọi softDeleteMany nữa.
const lifecycleEngine = require('./lifecycleEngine.service');
const ruleLifecycleAdapter = require('./ruleLifecycle.adapter');
const { LifecycleContext, LifecyclePermission } = require('./lifecycleContext');
const { Rule, LifecycleEvent } = require('../models');

const LC_STATES = LifecycleEvent.LIFECYCLE_STATES;
const LC_EVENTS = LifecycleEvent.EVENTS;

/**
 * ==================================================================
 * RULE (Sprint 8, Phần 1) - quy định dùng chung của cả website
 * ==================================================================
 *
 * MỘT service cho cả ba nhóm - đề bài yêu cầu "Only one service". Nhóm
 * (Website / Recipe / Contest) chỉ là giá trị của cột `type`, không phải một
 * chiều kiến trúc, nên ở đây không có hàm nào mang tên một nhóm cụ thể.
 *
 * MA TRẬN QUYỀN
 *   Guest    : ĐỌC được mọi quy định ĐÃ XUẤT BẢN. Không cần đăng nhập -
 *              /rules là trang công khai, người chưa có tài khoản cũng phải
 *              đọc được luật trước khi quyết định tham gia.
 *   Free     : như Guest.
 *   Premium  : như Guest.
 *   VIP      : như Guest.
 *   Admin    : quản lý toàn bộ, gồm cả các mục chưa xuất bản.
 *
 * DÙNG LẠI, KHÔNG DỰNG MỚI
 *   Quyền: recipeService.resolveViewerAccess - đúng nguồn quyền chung mà
 *   Recipe / Tip / Contest / Announcement / Feedback / Contact đang dùng. Ở đây
 *   KHÔNG có phép tính vai trò nào của riêng module.
 */
class RuleService {
  // ==================================================================
  // 0. QUYỀN
  // ==================================================================

  /** Dùng lại nguyên vẹn nguồn quyền chung của dự án. */
  async resolveViewerAccess(dbUser) {
    return recipeService.resolveViewerAccess(dbUser);
  }

  /**
   * Access object dùng chung mang cờ `isAdmin` - KHÔNG mang `role`. Đọc đúng cờ
   * đó thay vì suy lại từ tên vai trò, nếu không quyền ở đây sẽ lệch với các
   * module còn lại.
   */
  isAdmin(access) {
    return !!access && access.isAdmin === true;
  }

  assertIsAdmin(access) {
    if (!this.isAdmin(access)) {
      const error = new Error('Only administrators can manage rules.');
      error.status = 403;
      throw error;
    }
  }

  // ==================================================================
  // 1. DANH SÁCH LỰA CHỌN (view và validator dùng chung)
  // ==================================================================

  get types() { return Rule.TYPE_META; }
  get typeValues() { return Rule.TYPE_VALUES; }
  get categories() { return Rule.CATEGORIES; }

  get sortOptions() {
    return ['order', 'newest', 'oldest', 'updated', 'title'];
  }

  get bulkActions() {
    return ['publish', 'unpublish', 'delete'];
  }

  categoriesFor(type) {
    return Rule.CATEGORIES[type] || [];
  }

  categoryLabel(type, value) {
    return Rule.categoryLabel(type, value);
  }

  metaFor(type) {
    return Rule.metaFor(type);
  }

  /**
   * Đổi đoạn URL sang giá trị `type`, ném 404 nếu không khớp.
   *
   * Mọi trang /rules/:slug đi qua đây, nên một đường dẫn bịa ra rơi vào 404
   * chuẩn thay vì dựng một trang rỗng trông như thật.
   */
  typeFromSlugOrFail(slug) {
    const type = Rule.typeFromSlug(slug);
    if (!type) {
      const error = new Error('That rule section does not exist.');
      error.status = 404;
      throw error;
    }
    return type;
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
   * Mã neo dùng cho mục lục và liên kết sâu (#anchor).
   *
   * Sinh từ ID chứ không từ tiêu đề: tiêu đề đổi thì mọi liên kết đã chia sẻ sẽ
   * chết, còn ID thì không bao giờ đổi. Cắt phần đuôi ngẫu nhiên cho gọn.
   */
  anchorOf(plain) {
    return `rule-${String(plain.id).replace(/[^a-zA-Z0-9]/g, '').slice(-12)}`;
  }

  /**
   * Dữ liệu NGƯỜI ĐỌC được nhìn thấy.
   *
   * Liệt kê từng trường được phép ra ngoài thay vì trải cả dòng rồi xoá bớt -
   * cùng nguyên tắc với presentForOwner của Feedback / Contact. Người đọc không
   * cần biết ai soạn quy định hay khi nào nó được tạo.
   */
  presentPublic(row) {
    const plain = this.plain(row);
    if (!plain) return null;

    return {
      id: plain.id,
      anchor: this.anchorOf(plain),
      type: plain.type,
      category: plain.category,
      categoryLabel: this.categoryLabel(plain.type, plain.category),
      title: plain.title,
      content: plain.content,
      displayOrder: plain.display_order,
      updatedAt: plain.updated_at
    };
  }

  /** Dữ liệu khu QUẢN TRỊ được nhìn thấy - gồm trạng thái và người biên tập. */
  presentAdmin(row) {
    const plain = this.plain(row);
    if (!plain) return null;

    const base = this.presentPublic(plain);
    return {
      ...base,
      typeLabel: (this.metaFor(plain.type) || {}).label || plain.type,
      published: !!plain.published,
      statusLabel: plain.published ? 'Published' : 'Draft',
      createdAt: plain.created_at,
      createdBy: plain.author ? plain.author.username : null,
      updatedBy: plain.editor ? plain.editor.username : null
    };
  }

  // ==================================================================
  // 3. TRANG CÔNG KHAI
  // ==================================================================

  /**
   * Dữ liệu cho trang tổng /rules - ba thẻ dẫn vào ba nhóm.
   *
   * Một truy vấn GROUP BY cho cả ba thẻ (repository.summarizeByType), không phải
   * ba lần đọc bảng.
   */
  async getOverview() {
    const summary = await ruleRepository.summarizeByType({ publishedOnly: true });

    return Rule.TYPE_META.map(meta => {
      const stats = summary[meta.value] || { total: 0, lastUpdated: null };
      return {
        ...meta,
        href: `/rules/${meta.slug}`,
        total: stats.total,
        lastUpdated: stats.lastUpdated
      };
    });
  }

  /**
   * Dữ liệu cho MỘT trang nhóm: /rules/website, /rules/recipes, /rules/contests.
   *
   * Trả về đủ mọi thứ đề bài liệt kê cho một Rule page - tiêu đề, mô tả, mục
   * lục, các mục accordion, ngày cập nhật, và danh sách danh mục để lọc.
   *
   * PHẠM VI ÉP Ở SERVER: publishedOnly luôn bật. Bộ lọc của người đọc (`search`,
   * `category`) được truyền xuống repository NHƯNG không bao giờ ghi đè được
   * điều kiện này - xem buildWhere.
   *
   * TÌM KIẾM GIỚI HẠN TRONG NHÓM HIỆN TẠI: scope.type do đây đặt, không đọc từ
   * query string, nên không có cách nào gõ URL để tìm lan sang nhóm khác.
   */
  async getRulePage(slug, filters = {}) {
    const type = this.typeFromSlugOrFail(slug);
    const meta = this.metaFor(type);

    const search = this.normalizeText(filters.search, 120) || '';
    const category = this.normalizeText(filters.category, 100) || '';

    const [rows, categories, lastUpdated, relatedFaqs] = await Promise.all([
      ruleRepository.findAllForType(type, { search, category }),
      // Danh mục dựng từ TOÀN BỘ nhóm, không phải từ kết quả đã lọc: nếu không,
      // chọn một danh mục sẽ làm mọi lựa chọn khác biến mất khỏi ô lọc và người
      // đọc không quay lại được.
      ruleRepository.distinctCategories(type, { publishedOnly: true }),
      ruleRepository.lastUpdatedFor(type, { publishedOnly: true }),
      /**
       * "Related FAQ" (Sprint 8, Phần 2) - chiều ngược lại của tích hợp.
       *
       * Rules giải thích CHÍNH SÁCH, FAQ giải thích THẮC MẮC. Ở đây chỉ đọc danh
       * sách mục FAQ đã xuất bản thuộc cùng nhóm - KHÔNG chép một dòng nội dung
       * FAQ nào sang bảng rules.
       *
       * require đặt TRONG hàm chứ không ở đầu file: faq.service đã require
       * rule.repository, nên require chéo ở tầng module sẽ tạo vòng phụ thuộc và
       * một trong hai bên sẽ nhận về object rỗng lúc khởi động.
       */
      require('./faq.service').findFaqsForRuleType(type, 5)
    ]);

    const sections = rows.map(r => this.presentPublic(r));

    return {
      type,
      meta,
      title: meta.label,
      description: meta.description,
      lastUpdated,
      // Mục lục sinh từ CHÍNH danh sách sections, nên nó không bao giờ trỏ tới
      // một mục không có trên trang.
      tableOfContents: sections.map(s => ({
        anchor: s.anchor,
        title: s.title,
        categoryLabel: s.categoryLabel
      })),
      sections,
      categories: categories.map(c => ({
        value: c.value,
        label: this.categoryLabel(type, c.value),
        total: c.total
      })),
      relatedFaqs,
      filters: { search, category },
      // Để view phân biệt "nhóm này chưa có quy định nào" với "bộ lọc không khớp
      // gì" - hai tình huống cần hai câu trả lời khác nhau.
      isFiltered: !!(search || category)
    };
  }

  // ==================================================================
  // 4. KHU QUẢN TRỊ - ĐỌC
  // ==================================================================

  async findAllForAdmin(filters, access) {
    this.assertIsAdmin(access);
    const { defaultPageSize } = await settingService.getRuleSettings();
    // Admin thấy CẢ mục chưa xuất bản, nên không ép publishedOnly ở đây.
    const result = await ruleRepository.findAll(
      { ...filters, limit: filters.limit || defaultPageSize }, {}
    );
    return {
      count: result.count,
      rows: result.rows.map(row => this.presentAdmin(row))
    };
  }

  async getByIdForAdmin(id, access) {
    this.assertIsAdmin(access);
    const row = await ruleRepository.findById(id);
    if (!row) {
      const error = new Error('Rule not found.');
      error.status = 404;
      throw error;
    }
    return this.presentAdmin(row);
  }

  /** Số liệu cho các thẻ thống kê của trang quản trị. */
  async getSummary(access) {
    this.assertIsAdmin(access);

    const [published, all] = await Promise.all([
      ruleRepository.summarizeByType({ publishedOnly: true }),
      ruleRepository.summarizeByType({ publishedOnly: false })
    ]);

    const byType = Rule.TYPE_META.map(meta => {
      const total = (all[meta.value] || {}).total || 0;
      const live = (published[meta.value] || {}).total || 0;
      return {
        value: meta.value,
        label: meta.label,
        shortLabel: meta.shortLabel,
        total,
        published: live,
        // Nháp = tổng trừ đã xuất bản. Suy ra thay vì đếm lần nữa, nên hai con
        // số không thể mâu thuẫn.
        drafts: total - live,
        lastUpdated: (all[meta.value] || {}).lastUpdated || null
      };
    });

    return {
      byType,
      total: byType.reduce((sum, t) => sum + t.total, 0),
      published: byType.reduce((sum, t) => sum + t.published, 0),
      drafts: byType.reduce((sum, t) => sum + t.drafts, 0)
    };
  }

  // ==================================================================
  // 5. KHU QUẢN TRỊ - GHI
  // ==================================================================

  /**
   * Kiểm tra và chuẩn hoá dữ liệu đầu vào cho create/update.
   *
   * Đặt ở service chứ không ở validator vì đây là quy tắc NGHIỆP VỤ (nhóm nào là
   * hợp lệ, danh mục mặc định ra sao). Validator chỉ lo kiểu và độ dài.
   */
  buildPayload(data, { partial = false } = {}) {
    const payload = {};

    if (data.type !== undefined || !partial) {
      if (!Rule.TYPE_VALUES.includes(data.type)) {
        const error = new Error(
          `Rule type must be one of: ${Rule.TYPE_VALUES.join(', ')}.`
        );
        error.status = 400;
        throw error;
      }
      payload.type = data.type;
    }

    if (data.title !== undefined || !partial) {
      const title = this.normalizeText(data.title, 255);
      if (!title || title.length < 3) {
        const error = new Error('Please enter a rule title of at least 3 characters.');
        error.status = 400;
        throw error;
      }
      payload.title = title;
    }

    if (data.content !== undefined || !partial) {
      const content = this.normalizeText(data.content, 50000);
      if (!content || content.length < 10) {
        const error = new Error('Please enter rule content of at least 10 characters.');
        error.status = 400;
        throw error;
      }
      payload.content = content;
    }

    if (data.category !== undefined || !partial) {
      // Danh mục để trống thì về 'general' thay vì báo lỗi: nó là cách phân loại
      // để đọc cho dễ, không phải thông tin bắt buộc.
      payload.category = this.normalizeText(data.category, 100) || 'general';
    }

    if (data.displayOrder !== undefined) {
      const order = parseInt(data.displayOrder, 10);
      if (Number.isNaN(order) || order < 0) {
        const error = new Error('Display order must be a positive number.');
        error.status = 400;
        throw error;
      }
      payload.display_order = order;
    }

    if (data.published !== undefined) {
      payload.published = data.published === true || data.published === 'true' || data.published === 1;
    }

    return payload;
  }

  async create(data, access) {
    this.assertIsAdmin(access);

    const payload = this.buildPayload(data, { partial: false });

    // Mục mới luôn xuống CUỐI nhóm của nó khi admin không nói rõ vị trí. Bước
    // nhảy 10 để chèn vào giữa sau này không phải đánh số lại cả nhóm.
    if (payload.display_order === undefined) {
      const max = await ruleRepository.maxDisplayOrder(payload.type);
      payload.display_order = max + 10;
    }

    const created = await ruleRepository.create({
      id: `rul-${crypto.randomUUID()}`,
      ...payload,
      // Mặc định là NHÁP nếu admin không bật xuất bản ngay.
      published: payload.published === undefined ? false : payload.published,
      created_by: access.userId,
      updated_by: access.userId
    });

    return this.presentAdmin(await ruleRepository.findById(created.id));
  }

  async update(id, data, access) {
    this.assertIsAdmin(access);

    const row = await ruleRepository.findById(id);
    if (!row) {
      const error = new Error('Rule not found.');
      error.status = 404;
      throw error;
    }

    const payload = this.buildPayload(data, { partial: true });

    /**
     * Đổi nhóm thì phải cấp lại số thứ tự.
     *
     * Số thứ tự chỉ có nghĩa TRONG một nhóm. Mang nguyên số cũ sang nhóm mới sẽ
     * chèn mục này vào giữa danh sách của nhóm đó một cách ngẫu nhiên - trừ khi
     * admin nói rõ vị trí mới trong cùng lần sửa.
     */
    if (payload.type && payload.type !== row.type && payload.display_order === undefined) {
      const max = await ruleRepository.maxDisplayOrder(payload.type);
      payload.display_order = max + 10;
    }

    const updated = await ruleRepository.update(id, {
      ...payload,
      updated_by: access.userId
    });

    return this.presentAdmin(updated);
  }

  /** Xuất bản / gỡ xuống. Một hàm cho cả hai chiều - chúng là cùng một thao tác. */
  async setPublished(id, published, access) {
    this.assertIsAdmin(access);

    const row = await ruleRepository.findById(id);
    if (!row) {
      const error = new Error('Rule not found.');
      error.status = 404;
      throw error;
    }

    const updated = await ruleRepository.update(id, {
      published: !!published,
      updated_by: access.userId
    });
    return this.presentAdmin(updated);
  }

  // ==================================================================
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.1)
  // ==================================================================

  /**
   * Dịch quyền SẴN CÓ của dự án sang kết quả mà engine đọc được.
   *
   * KHÔNG thiết kế lại phân quyền (Sprint B Phần 3.1, Bước 6): quyền vẫn do
   * `access` quyết định như mọi nơi khác. Ở đây chỉ đóng gói KẾT QUẢ, vì engine
   * cố ý không biết vai trò là gì (Sprint A Quyết định 9).
   *
   * Cũng chính vì đi qua engine mà một lần thử trái phép giờ để lại sự kiện
   * `permission_denied` trong nhật ký - trước đây assertIsAdmin ném lỗi và
   * không ai ghi lại gì.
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
      // Giữ NGUYÊN câu chữ của assertIsAdmin để người dùng không thấy khác đi.
      reason: admin ? null : 'Only administrators can manage rules.'
    });
  }

  lifecycleContext(access, extra = {}) {
    return new LifecycleContext({
      permission: this.lifecyclePermission(access),
      adapter: ruleLifecycleAdapter,
      strategy: ruleLifecycleAdapter.strategy,
      source: LifecycleEvent.SOURCES.ADMIN,
      ...extra
    });
  }

  /**
   * Xoá = CHUYỂN VÀO THÙNG RÁC.
   *
   * Nhóm A (Simple Delete) không có bước yêu cầu/duyệt/đếm ngược, nhưng vẫn đi
   * đúng MỘT quy trình chung, chỉ bỏ qua các chặng tuỳ chọn - nên vẫn là hai
   * bước active -> delete_approved -> trash trên bản đồ đã đóng băng ở Sprint B
   * Phần 2. Hai bước dùng CHUNG một context nên chúng có cùng correlation_id và
   * ghép lại thành một câu chuyện trong nhật ký.
   *
   * Dữ liệu KHÔNG mất: adapter đặt deleted_at, nên mọi truy vấn công khai
   * (paranoid) tự động không thấy nó nữa - không phải sửa câu truy vấn nào.
   */
  async remove(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);

    await lifecycleEngine.transition({
      entityType: 'rule',
      entityId: id,
      event: LC_EVENTS.DELETE_APPROVED,
      toLifecycleState: LC_STATES.DELETE_APPROVED
    }, context);

    await lifecycleEngine.transition({
      entityType: 'rule',
      entityId: id,
      event: LC_EVENTS.MOVED_TO_TRASH,
      toLifecycleState: LC_STATES.TRASH
    }, context);

    return { id, deleted: true };
  }

  /** Khôi phục từ Thùng rác. Quy định quay lại đúng trạng thái xuất bản cũ. */
  async restore(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);
    await lifecycleEngine.transition({
      entityType: 'rule',
      entityId: id,
      event: LC_EVENTS.RESTORED,
      toLifecycleState: LC_STATES.ACTIVE
    }, context);
    return { id, restored: true };
  }

  /**
   * Xoá VĨNH VIỄN - xoá thật khỏi cơ sở dữ liệu (Sprint A Quyết định 11).
   * Adapter chặn nếu mục chưa nằm trong Thùng rác.
   */
  async purge(id, access, options = {}) {
    const context = this.lifecycleContext(access, options);
    await lifecycleEngine.transition({
      entityType: 'rule',
      entityId: id,
      event: LC_EVENTS.PURGED,
      toLifecycleState: LC_STATES.PURGED
    }, context);
    return { id, purged: true };
  }

  /** Những quy định đang nằm trong Thùng rác. */
  async findTrash(access, { type = null } = {}) {
    this.assertIsAdmin(access);
    const rows = await ruleRepository.findByLifecycleState(LC_STATES.TRASH, { type });
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      type: row.type,
      typeLabel: Rule.metaFor(row.type).label,
      category: row.category,
      deletedAt: row.deleted_at,
      purgeAfter: row.purge_after
    }));
  }

  /** Nhật ký vòng đời của MỘT quy định - Timeline dùng chung. */
  async getTimeline(id, access) {
    this.assertIsAdmin(access);
    const events = await lifecycleEngine.getTimeline('rule', id);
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

  /**
   * Publish / Unpublish / Delete cho nhiều mục một lần.
   * Xoá luôn là XOÁ MỀM - cùng quy ước với Feedback và Contact.
   */
  async bulkAction(ids, action, access) {
    this.assertIsAdmin(access);

    const list = Array.isArray(ids) ? ids.filter(Boolean).map(String) : [];
    if (!list.length) {
      const error = new Error('Select at least one rule.');
      error.status = 400;
      throw error;
    }
    if (!this.bulkActions.includes(action)) {
      const error = new Error('Unknown bulk action.');
      error.status = 400;
      throw error;
    }

    /**
     * Xoá hàng loạt = từng mục đi qua engine, KHÔNG phải một câu UPDATE.
     *
     * Chậm hơn, và cố ý: mỗi mục phải được adapter thẩm định riêng và phải để
     * lại sự kiện riêng, nếu không nhật ký kiểm toán sẽ có một dòng "đã xoá 40
     * mục" mà không nói được mục nào. Một mục bị chặn KHÔNG làm hỏng cả lô -
     * thành công một phần là kết quả đã thiết kế (Sprint B Phần 1, R7).
     *
     * Cùng một batch_id cho cả lô, nên sau này "hoàn tác lô vừa rồi" là một câu
     * hỏi trả lời được.
     */
    if (action === 'delete') {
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

    const affected = await ruleRepository.updateMany(list, {
      published: action === 'publish',
      updated_by: access.userId
    });
    return { action, affected };
  }

  /**
   * Sắp xếp lại: nhận danh sách id theo ĐÚNG thứ tự mong muốn.
   *
   * Client gửi thứ tự chứ không gửi từng con số - số thứ tự là chi tiết lưu trữ,
   * và để client tự tính sẽ khiến hai lần kéo thả liên tiếp sinh ra số trùng
   * nhau. Ở đây đánh lại đều đặn theo bước 10.
   *
   * Ghi trong MỘT giao dịch (repository.applyOrder): hỏng giữa chừng thì không
   * dòng nào đổi, nên danh sách không bao giờ rơi vào trạng thái nửa cũ nửa mới.
   */
  async reorder(ids, access) {
    this.assertIsAdmin(access);

    const list = Array.isArray(ids) ? ids.filter(Boolean).map(String) : [];
    if (!list.length) {
      const error = new Error('Send the rule order to save.');
      error.status = 400;
      throw error;
    }

    const entries = list.map((id, index) => ({
      id,
      displayOrder: (index + 1) * 10,
      updatedBy: access.userId
    }));

    const affected = await ruleRepository.applyOrder(entries);
    return { affected };
  }
}

module.exports = new RuleService();
