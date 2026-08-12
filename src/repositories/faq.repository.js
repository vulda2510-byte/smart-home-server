'use strict';
const { Op } = require('sequelize');
const { sequelize, FAQ, FaqHelpfulVote, User } = require('../models');

/**
 * TẦNG TRUY VẤN của các mục FAQ đã biên tập (bảng `faqs` + `faq_helpful_votes`).
 *
 * Hàng chờ câu hỏi nằm ở faqQuestion.repository - hai bảng khác nhau, hai vòng
 * đời khác nhau, nhưng CÙNG một module: faqQuestion.service gọi sang đây khi
 * chuyển một câu hỏi thành mục FAQ.
 *
 * Cùng chữ ký findAll(filters, scope) như rule / feedback / contact repository:
 * `scope` do SERVICE dựng từ quyền người xem và không bao giờ nhận thẳng từ
 * query string, nên không một tham số URL nào mở được bản nháp cho khách.
 *
 * Repository KHÔNG chứa quy tắc nghiệp vụ: ai được xuất bản, ngưỡng gộp trùng là
 * bao nhiêu, phiếu Helpful có được đổi ý không - tất cả nằm ở tầng service.
 */
class FaqRepository {
  constructor() {
    this.authorInclude = {
      model: User,
      as: 'author',
      attributes: ['id', 'username'],
      required: false
    };

    this.editorInclude = {
      model: User,
      as: 'editor',
      attributes: ['id', 'username'],
      required: false
    };
  }

  async runInTransaction(handler) {
    return sequelize.transaction(handler);
  }

  // ------------------------------------------------------------------
  // 1. GHI
  // ------------------------------------------------------------------

  async create(data, options = {}) {
    return FAQ.create(data, options);
  }

  async update(id, patch) {
    await FAQ.update(patch, { where: { id } });
    return this.findById(id);
  }

  /** Cập nhật hàng loạt - dùng cho Bulk Actions. */
  async updateMany(ids, patch) {
    const [count] = await FAQ.update(patch, { where: { id: { [Op.in]: ids } } });
    return count;
  }

  // ------------------------------------------------------------------
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.1)
  //
  //     Thao tác ghi thô. Quyết định KHI NÀO gọi cái nào là của
  //     faqLifecycle.adapter - repository không giữ quy tắc nào.
  // ------------------------------------------------------------------

  /** Nạp một dòng KỂ CẢ khi đã xoá mềm - Thùng rác chỉ chứa những dòng như thế. */
  async findByIdIncludingDeleted(id) {
    return FAQ.findByPk(id, { paranoid: false });
  }

  /** Đọc NHIỀU FAQ theo id, kể cả dòng đã xoá mềm - một truy vấn cho cả trang. */
  async findByIdsIncludingDeleted(ids) {
    if (!ids || !ids.length) return [];
    return FAQ.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
  }

  /**
   * Ghi trạng thái vòng đời lên MỘT bản ghi đã nạp sẵn.
   * Dùng instance.update: update-theo-điều-kiện trên model paranoid tự chèn
   * "deleted_at IS NULL" nên không chạm được dòng trong Thùng rác.
   */
  async applyLifecycle(entity, patch, options = {}) {
    return entity.update(patch, { transaction: options.transaction });
  }

  async softDelete(id, options = {}) {
    return FAQ.destroy({ where: { id }, transaction: options.transaction });
  }

  async restoreRow(id, options = {}) {
    return FAQ.restore({ where: { id }, transaction: options.transaction });
  }

  /** XOÁ THẬT. Chỉ engine gọi, và chỉ sau khi adapter đã đồng ý. */
  async hardDelete(id, options = {}) {
    return FAQ.destroy({ where: { id }, force: true, transaction: options.transaction });
  }

  /**
   * Số câu hỏi trong hàng chờ đang trỏ tới mục FAQ này.
   *
   * Đọc thẳng bảng faq_questions thay vì gọi faqQuestion.repository: tránh phụ
   * thuộc vòng giữa hai repository của cùng một module.
   */
  async countQuestionsConvertedTo(faqId) {
    const [row] = await sequelize.query(
      'SELECT COUNT(*) AS total FROM faq_questions WHERE converted_faq_id = :id',
      { replacements: { id: faqId }, type: sequelize.QueryTypes.SELECT }
    );
    return row ? Number(row.total) || 0 : 0;
  }

  /** Danh sách theo trạng thái vòng đời - phục vụ Thùng rác. */
  async findByLifecycleState(state, { category = null } = {}) {
    const where = { lifecycle_state: state };
    if (category) where.category = category;
    return FAQ.findAll({ where, paranoid: false, order: [['updated_at', 'DESC']] });
  }

  /** Xoá mềm (paranoid). Dữ liệu vẫn nằm trong bảng. */
  async softDeleteMany(ids) {
    return FAQ.destroy({ where: { id: { [Op.in]: ids } } });
  }

  /**
   * Tăng lượt xem bằng UPDATE nguyên tử.
   *
   * KHÔNG đọc-rồi-ghi: hai người mở cùng một mục trong cùng một khoảnh khắc sẽ
   * cùng đọc ra N rồi cùng ghi N+1, làm mất một lượt. `increment` sinh ra
   * `SET view_count = view_count + 1` nên cơ sở dữ liệu tự giải quyết tranh chấp.
   */
  async incrementViews(id) {
    return FAQ.increment('view_count', { by: 1, where: { id } });
  }

  // ------------------------------------------------------------------
  // 2. ĐỌC MỘT DÒNG
  // ------------------------------------------------------------------

  async findById(id) {
    return FAQ.findByPk(id, {
      include: [this.authorInclude, this.editorInclude]
    });
  }

  /** Một mục ĐÃ XUẤT BẢN - lối đọc của trang công khai. */
  async findPublishedById(id) {
    return FAQ.findOne({
      where: { id, status: FAQ.PUBLIC_STATUS }
    });
  }

  // ------------------------------------------------------------------
  // 3. DANH SÁCH + BỘ LỌC + PHÂN TRANG
  // ------------------------------------------------------------------

  /**
   * Dựng mệnh đề WHERE từ bộ lọc người dùng chọn và phạm vi service ép.
   *
   * Tách riêng khỏi findAll để thống kê và danh sách danh mục đếm trên ĐÚNG tập
   * dòng mà bảng đang hiển thị.
   */
  buildWhere(filters = {}, scope = {}) {
    const {
      search = '', category = '', status = '', ruleType = '',
      dateFrom = '', dateTo = ''
    } = filters;

    const where = {};
    const and = [];

    // --- Phạm vi bắt buộc: service quyết định, client không đặt được ---
    // Trang công khai LUÔN bị ép về published. Không tham số URL nào gỡ được
    // điều kiện này vì nó được đặt SAU khi bộ lọc người dùng đã đọc xong.
    if (scope.publishedOnly) where.status = FAQ.PUBLIC_STATUS;
    if (scope.ruleType) where.related_rule_type = scope.ruleType;
    // Loại một mục ra khỏi danh sách "Related FAQ" của chính nó.
    if (scope.excludeId) where.id = { [Op.ne]: scope.excludeId };

    // --- Bộ lọc người dùng chọn ---
    if (category) where.category = category;
    if (!scope.publishedOnly && status) where.status = status;
    if (!scope.ruleType && ruleType) where.related_rule_type = ruleType;

    // Khoảng ngày cập nhật. dateTo tính TRỌN ngày được chọn (đến 23:59:59), nếu
    // không thì chọn cùng một ngày cho cả hai ô sẽ luôn ra rỗng.
    // Khoá của mệnh đề này là SYMBOL (Op.gte / Op.lte) mà Object.keys() không
    // nhìn thấy - theo dõi bằng cờ tường minh thay vì đếm khoá.
    const updatedRange = {};
    let hasDateFilter = false;
    if (dateFrom) { updatedRange[Op.gte] = new Date(`${dateFrom}T00:00:00`); hasDateFilter = true; }
    if (dateTo) { updatedRange[Op.lte] = new Date(`${dateTo}T23:59:59.999`); hasDateFilter = true; }
    if (hasDateFilter) where.updated_at = updatedRange;

    /**
     * SMART SEARCH - quét cả ba trường mà đề bài liệt kê: Title, Question, Answer.
     *
     * Không JOIN sang users: tìm theo tên admin biên tập không phải thứ người đọc
     * cần, và JOIN sẽ nhân bản dòng làm hỏng cả count lẫn limit.
     */
    if (search) {
      and.push({
        [Op.or]: [
          { title: { [Op.like]: `%${search}%` } },
          { question: { [Op.like]: `%${search}%` } },
          { answer: { [Op.like]: `%${search}%` } }
        ]
      });
    }

    if (and.length) where[Op.and] = and;
    return where;
  }

  async findAll(filters = {}, scope = {}) {
    const { page = 1, limit = 10, sort = 'recent' } = filters;

    const parsedLimit = Math.max(1, parseInt(limit, 10) || 10);
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);

    /**
     * 'popular' xếp theo lượt xem - đây là nguồn của khối "Popular Questions".
     * 'helpful' xếp theo số phiếu Yes; mục chưa ai bầu tự nhiên rơi xuống cuối.
     * Mọi lựa chọn đều kèm khoá phụ để thứ tự ổn định giữa các lần tải trang.
     */
    const orders = {
      recent: [['updated_at', 'DESC'], ['title', 'ASC']],
      oldest: [['created_at', 'ASC'], ['title', 'ASC']],
      popular: [['view_count', 'DESC'], ['updated_at', 'DESC']],
      helpful: [['helpful_count', 'DESC'], ['view_count', 'DESC']],
      title: [['title', 'ASC']]
    };

    return FAQ.findAndCountAll({
      where: this.buildWhere(filters, scope),
      include: scope.publishedOnly ? [] : [this.authorInclude, this.editorInclude],
      order: orders[sort] || orders.recent,
      limit: parsedLimit,
      offset: (parsedPage - 1) * parsedLimit,
      distinct: true
    });
  }

  /**
   * Danh sách rút gọn, KHÔNG phân trang - dùng cho các khối phụ của trang công
   * khai (Popular / Recently Updated / Related).
   */
  async findTop({ order = 'popular', limit = 5, ruleType = null, category = null, excludeId = null } = {}) {
    const where = { status: FAQ.PUBLIC_STATUS };
    if (ruleType) where.related_rule_type = ruleType;
    if (category) where.category = category;
    if (excludeId) where.id = { [Op.ne]: excludeId };

    const orders = {
      popular: [['view_count', 'DESC'], ['updated_at', 'DESC']],
      recent: [['updated_at', 'DESC']],
      helpful: [['helpful_count', 'DESC'], ['view_count', 'DESC']]
    };

    return FAQ.findAll({
      where,
      order: orders[order] || orders.popular,
      limit: Math.max(1, parseInt(limit, 10) || 5)
    });
  }

  /**
   * "Related FAQs" của một mục.
   *
   * Ưu tiên CÙNG DANH MỤC trước, sau đó mới tới cùng nhóm quy định - hai truy vấn
   * nhỏ thay vì một truy vấn ORDER BY CASE phức tạp, và nơi gọi chỉ việc ghép rồi
   * cắt. Rẻ vì cả hai đều có chỉ mục và giới hạn số dòng.
   */
  async findRelated(faq, limit = 4) {
    const sameCategory = await FAQ.findAll({
      where: {
        status: FAQ.PUBLIC_STATUS,
        category: faq.category,
        id: { [Op.ne]: faq.id }
      },
      order: [['view_count', 'DESC']],
      limit
    });

    if (sameCategory.length >= limit || !faq.related_rule_type) return sameCategory;

    const taken = sameCategory.map(r => r.id).concat(faq.id);
    const sameRuleType = await FAQ.findAll({
      where: {
        status: FAQ.PUBLIC_STATUS,
        related_rule_type: faq.related_rule_type,
        id: { [Op.notIn]: taken }
      },
      order: [['view_count', 'DESC']],
      limit: limit - sameCategory.length
    });

    return sameCategory.concat(sameRuleType);
  }

  // ------------------------------------------------------------------
  // 4. TỔNG HỢP
  // ------------------------------------------------------------------

  /** Số mục theo từng trạng thái - dùng cho thẻ thống kê của khu quản trị. */
  async countByStatus() {
    const rows = await FAQ.findAll({
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      group: ['status'],
      raw: true
    });

    const map = {};
    FAQ.STATUS_VALUES.forEach(s => { map[s] = 0; });
    rows.forEach(r => { map[r.status] = Number(r.total) || 0; });
    return map;
  }

  /**
   * Những danh mục THẬT SỰ đang có bài đã xuất bản.
   *
   * Bộ lọc danh mục của trang công khai dựng từ đây chứ không từ danh sách khai
   * báo ở model: một danh mục rỗng xuất hiện trong ô lọc chỉ dẫn tới kết quả
   * trống.
   */
  async distinctCategories({ publishedOnly = true } = {}) {
    const where = publishedOnly ? { status: FAQ.PUBLIC_STATUS } : {};

    const rows = await FAQ.findAll({
      attributes: ['category', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      where,
      group: ['category'],
      order: [['category', 'ASC']],
      raw: true
    });

    return rows.map(r => ({ value: r.category, total: Number(r.total) || 0 }));
  }

  /**
   * Xếp hạng theo mức hữu ích - dùng cho thẻ "Most / Least Helpful FAQ".
   *
   * CHỈ tính những mục đã có ít nhất `minVotes` phiếu: một mục 1/1 phiếu sẽ đạt
   * 100% và chiếm mất vị trí đầu bảng của một mục 180/200 phiếu, khiến con số
   * mất hoàn toàn ý nghĩa.
   */
  async rankByHelpfulness({ direction = 'DESC', minVotes = 1, limit = 5 } = {}) {
    const total = sequelize.literal('(helpful_count + not_helpful_count)');
    const ratio = sequelize.literal('(helpful_count / (helpful_count + not_helpful_count))');

    return FAQ.findAll({
      attributes: {
        include: [[ratio, 'helpful_ratio'], [total, 'total_votes']]
      },
      where: {
        status: FAQ.PUBLIC_STATUS,
        [Op.and]: sequelize.where(total, { [Op.gte]: minVotes })
      },
      order: [[ratio, direction], ['helpful_count', direction]],
      limit
    });
  }

  // ------------------------------------------------------------------
  // 5. PHIẾU HELPFUL
  // ------------------------------------------------------------------

  async findVote(faqId, voterKey) {
    return FaqHelpfulVote.findOne({ where: { faq_id: faqId, voter_key: voterKey } });
  }

  async createVote(data) {
    return FaqHelpfulVote.create(data);
  }

  async updateVote(id, helpful) {
    await FaqHelpfulVote.update({ helpful }, { where: { id } });
    return FaqHelpfulVote.findByPk(id);
  }

  /**
   * Điều chỉnh hai bộ đếm trên chính dòng FAQ.
   *
   * Dùng increment với số âm/dương thay vì đọc-rồi-ghi, cùng lý do với
   * incrementViews: hai người bầu cùng lúc không được làm mất phiếu của nhau.
   */
  async adjustHelpfulCounts(faqId, { helpfulDelta = 0, notHelpfulDelta = 0 }) {
    const changes = {};
    if (helpfulDelta) changes.helpful_count = helpfulDelta;
    if (notHelpfulDelta) changes.not_helpful_count = notHelpfulDelta;
    if (!Object.keys(changes).length) return null;

    return FAQ.increment(changes, { where: { id: faqId } });
  }
}

module.exports = new FaqRepository();
