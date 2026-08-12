'use strict';
const { Op } = require('sequelize');
const { sequelize, Rule, User } = require('../models');

/**
 * TẦNG TRUY VẤN DUY NHẤT của module Rule.
 *
 * MỘT repository cho cả ba nhóm (Website / Recipe / Contest) - đề bài yêu cầu
 * "Only one repository". Nhóm chỉ là một điều kiện lọc (`type`), không phải một
 * chiều kiến trúc.
 *
 * Cùng chữ ký findAll(filters, scope) như contest / feedback / contact
 * repository: `scope` do SERVICE dựng từ quyền người xem và không bao giờ nhận
 * thẳng từ query string, nên không một tham số URL nào mở được các mục CHƯA
 * XUẤT BẢN cho khách.
 *
 * Repository KHÔNG chứa quy tắc nghiệp vụ: ai được sửa, thứ tự mới tính ra sao,
 * xuất bản có được phép không - tất cả nằm ở rule.service.
 */
class RuleRepository {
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
    return Rule.create(data, options);
  }

  async update(id, patch) {
    await Rule.update(patch, { where: { id } });
    return this.findById(id);
  }

  /** Cập nhật hàng loạt - dùng cho Bulk Actions (publish / unpublish). */
  async updateMany(ids, patch) {
    const [count] = await Rule.update(patch, { where: { id: { [Op.in]: ids } } });
    return count;
  }

  /** Xoá mềm (paranoid). Dữ liệu vẫn nằm trong bảng. */
  async softDeleteMany(ids) {
    return Rule.destroy({ where: { id: { [Op.in]: ids } } });
  }

  // ------------------------------------------------------------------
  // 1b. VÒNG ĐỜI (Epic 1, Sprint B Phần 3.1)
  //
  //     Chỉ là các thao tác ghi thô. Quyết định KHI NÀO gọi cái nào là của
  //     ruleLifecycle.adapter - repository không biết quy tắc nào.
  // ------------------------------------------------------------------

  /**
   * Nạp một dòng KỂ CẢ khi đã xoá mềm.
   *
   * findById thường không thấy dòng trong Thùng rác (paranoid lọc mất), mà
   * khôi phục và xoá vĩnh viễn thì chỉ làm việc với đúng những dòng đó.
   */
  async findByIdIncludingDeleted(id) {
    return Rule.findByPk(id, { paranoid: false });
  }

  /** Đọc NHIỀU quy định theo id, kể cả dòng đã xoá mềm - một truy vấn cho cả trang. */
  async findByIdsIncludingDeleted(ids) {
    if (!ids || !ids.length) return [];
    return Rule.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
  }

  /**
   * Ghi trạng thái vòng đời lên MỘT bản ghi đã nạp sẵn.
   *
   * Dùng instance.update chứ không dùng Rule.update(where): câu lệnh update
   * theo điều kiện sẽ tự chèn "deleted_at IS NULL" trên model paranoid, nên
   * không bao giờ chạm được vào dòng đang nằm trong Thùng rác.
   */
  async applyLifecycle(entity, patch, options = {}) {
    return entity.update(patch, { transaction: options.transaction });
  }

  async softDelete(id, options = {}) {
    return Rule.destroy({ where: { id }, transaction: options.transaction });
  }

  async restoreRow(id, options = {}) {
    return Rule.restore({ where: { id }, transaction: options.transaction });
  }

  /** XOÁ THẬT. Chỉ engine được gọi, và chỉ sau khi adapter đã đồng ý. */
  async hardDelete(id, options = {}) {
    return Rule.destroy({ where: { id }, force: true, transaction: options.transaction });
  }

  /**
   * Số FAQ đang trỏ tới nhóm quy định này.
   *
   * Đọc thẳng bảng faqs thay vì gọi faq.repository: hai module đã liên kết hai
   * chiều từ Sprint 8, và require chéo hai repository sẽ tạo phụ thuộc vòng.
   */
  async countRelatedFaqs(type) {
    const [row] = await sequelize.query(
      `SELECT COUNT(*) AS total FROM faqs
       WHERE related_rule_type = :type AND status = 'published' AND deleted_at IS NULL`,
      { replacements: { type }, type: sequelize.QueryTypes.SELECT }
    );
    return row ? Number(row.total) || 0 : 0;
  }

  /** Danh sách đang nằm trong Thùng rác - phục vụ khôi phục / xoá vĩnh viễn. */
  async findByLifecycleState(state, { type = null } = {}) {
    const where = { lifecycle_state: state };
    if (type) where.type = type;
    return Rule.findAll({
      where,
      paranoid: false,
      order: [['updated_at', 'DESC']]
    });
  }

  /**
   * Ghi thứ tự mới cho nhiều mục trong MỘT giao dịch.
   *
   * Toàn bộ hoặc không gì cả: nếu ghi từng dòng rời rạc mà hỏng giữa chừng thì
   * danh sách rơi vào trạng thái nửa cũ nửa mới, và admin không có cách nào biết
   * thứ tự nào đang thật sự có hiệu lực.
   */
  async applyOrder(entries) {
    return sequelize.transaction(async (transaction) => {
      for (const entry of entries) {
        await Rule.update(
          { display_order: entry.displayOrder, updated_by: entry.updatedBy || null },
          { where: { id: entry.id }, transaction }
        );
      }
      return entries.length;
    });
  }

  // ------------------------------------------------------------------
  // 2. ĐỌC MỘT DÒNG
  // ------------------------------------------------------------------

  async findById(id) {
    return Rule.findByPk(id, {
      include: [this.authorInclude, this.editorInclude]
    });
  }

  /**
   * Số thứ tự lớn nhất đang dùng trong một nhóm.
   *
   * Mục mới luôn xuống CUỐI nhóm của nó. Đọc cả dòng đã xoá mềm
   * (paranoid: false) để một mục vừa xoá không nhường lại chỗ cho mục mới - nếu
   * khôi phục nó sau này thì hai mục sẽ không đụng số.
   */
  async maxDisplayOrder(type) {
    const row = await Rule.findOne({
      attributes: [[sequelize.fn('MAX', sequelize.col('display_order')), 'max_order']],
      where: { type },
      paranoid: false,
      raw: true
    });
    return row && row.max_order !== null ? Number(row.max_order) : 0;
  }

  // ------------------------------------------------------------------
  // 3. DANH SÁCH + BỘ LỌC + PHÂN TRANG
  // ------------------------------------------------------------------

  /**
   * Dựng mệnh đề WHERE từ bộ lọc người dùng chọn và phạm vi service ép.
   *
   * Tách riêng khỏi findAll để thống kê và bộ lọc danh mục đếm trên ĐÚNG tập
   * dòng mà danh sách đang hiển thị.
   */
  buildWhere(filters = {}, scope = {}) {
    const {
      search = '', type = '', category = '', published = '',
      dateFrom = '', dateTo = ''
    } = filters;

    const where = {};
    const and = [];

    // --- Phạm vi bắt buộc: service quyết định, client không đặt được ---
    // Trang công khai LUÔN bị ép published = true. Không tham số URL nào gỡ được
    // điều kiện này vì nó được đặt sau khi bộ lọc người dùng đã đọc xong.
    if (scope.type) where.type = scope.type;
    if (scope.publishedOnly) where.published = true;

    // --- Bộ lọc người dùng chọn ---
    if (!scope.type && type) where.type = type;
    if (category) where.category = category;
    // Chuỗi '' nghĩa là "bất kỳ"; chỉ '0'/'1' mới thành điều kiện thật.
    if (!scope.publishedOnly && (published === '1' || published === '0')) {
      where.published = published === '1';
    }

    // Khoảng ngày cập nhật. dateTo tính TRỌN ngày được chọn (đến 23:59:59), nếu
    // không thì chọn cùng một ngày cho cả hai ô sẽ luôn ra rỗng.
    // Khoá của mệnh đề này là SYMBOL (Op.gte / Op.lte) mà Object.keys() không
    // nhìn thấy - theo dõi bằng cờ tường minh thay vì đếm khoá.
    const updatedRange = {};
    let hasDateFilter = false;
    if (dateFrom) { updatedRange[Op.gte] = new Date(`${dateFrom}T00:00:00`); hasDateFilter = true; }
    if (dateTo) { updatedRange[Op.lte] = new Date(`${dateTo}T23:59:59.999`); hasDateFilter = true; }
    if (hasDateFilter) where.updated_at = updatedRange;

    // Từ khoá: tiêu đề và nội dung. Không JOIN sang users - tìm theo tên admin
    // soạn thảo không phải thứ ai cần ở trang quy định, và JOIN sẽ nhân bản dòng
    // làm hỏng cả count lẫn limit.
    if (search) {
      and.push({
        [Op.or]: [
          { title: { [Op.like]: `%${search}%` } },
          { content: { [Op.like]: `%${search}%` } }
        ]
      });
    }

    if (and.length) where[Op.and] = and;
    return where;
  }

  async findAll(filters = {}, scope = {}) {
    const { page = 1, limit = 20, sort = 'order' } = filters;

    const parsedLimit = Math.max(1, parseInt(limit, 10) || 20);
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);

    /**
     * 'order' là mặc định và luôn kèm ['title','ASC'] làm khoá phụ.
     *
     * display_order KHÔNG duy nhất (cố ý - xem migration), nên chỉ sắp theo nó
     * thì hai mục cùng số sẽ đổi chỗ ngẫu nhiên giữa các lần tải trang. Khoá phụ
     * làm thứ tự ổn định.
     */
    const orders = {
      order: [['type', 'ASC'], ['display_order', 'ASC'], ['title', 'ASC']],
      newest: [['created_at', 'DESC']],
      oldest: [['created_at', 'ASC']],
      updated: [['updated_at', 'DESC']],
      title: [['title', 'ASC']]
    };

    return Rule.findAndCountAll({
      where: this.buildWhere(filters, scope),
      include: [this.authorInclude, this.editorInclude],
      order: orders[sort] || orders.order,
      limit: parsedLimit,
      offset: (parsedPage - 1) * parsedLimit,
      distinct: true
    });
  }

  /**
   * TOÀN BỘ mục của một nhóm, không phân trang - dùng cho trang công khai.
   *
   * Trang quy định phải hiện đủ mục lục và accordion trong một lần tải; phân
   * trang ở đây sẽ khiến mục lục nói dối về những gì có trên trang.
   */
  async findAllForType(type, filters = {}) {
    return Rule.findAll({
      where: this.buildWhere(filters, { type, publishedOnly: true }),
      order: [['display_order', 'ASC'], ['title', 'ASC']]
    });
  }

  // ------------------------------------------------------------------
  // 4. TỔNG HỢP
  // ------------------------------------------------------------------

  /**
   * Số mục đã xuất bản và lần cập nhật gần nhất của TỪNG nhóm.
   *
   * Một truy vấn GROUP BY cho cả ba thẻ ở trang /rules, thay vì ba lần đọc bảng
   * hay tải hết bản ghi rồi đếm trong JavaScript.
   */
  async summarizeByType({ publishedOnly = true } = {}) {
    const where = publishedOnly ? { published: true } : {};

    const rows = await Rule.findAll({
      attributes: [
        'type',
        [sequelize.fn('COUNT', sequelize.col('id')), 'total'],
        [sequelize.fn('MAX', sequelize.col('updated_at')), 'last_updated']
      ],
      where,
      group: ['type'],
      raw: true
    });

    const map = {};
    rows.forEach(r => {
      map[r.type] = {
        total: Number(r.total) || 0,
        lastUpdated: r.last_updated || null
      };
    });
    return map;
  }

  /**
   * Những danh mục THẬT SỰ đang có bài trong một nhóm.
   *
   * Bộ lọc danh mục của trang công khai dựng từ đây chứ không từ danh sách gợi ý
   * ở model: một danh mục chưa có mục nào xuất hiện trong ô lọc chỉ dẫn tới kết
   * quả rỗng, và một danh mục admin tự nhập vẫn phải lọc được.
   */
  async distinctCategories(type, { publishedOnly = true } = {}) {
    const where = { type };
    if (publishedOnly) where.published = true;

    const rows = await Rule.findAll({
      attributes: [
        'category',
        [sequelize.fn('COUNT', sequelize.col('id')), 'total']
      ],
      where,
      group: ['category'],
      order: [['category', 'ASC']],
      raw: true
    });

    return rows.map(r => ({ value: r.category, total: Number(r.total) || 0 }));
  }

  /** Lần cập nhật gần nhất của một nhóm - dùng cho dòng "Last Updated". */
  async lastUpdatedFor(type, { publishedOnly = true } = {}) {
    const where = { type };
    if (publishedOnly) where.published = true;

    const row = await Rule.findOne({
      attributes: [[sequelize.fn('MAX', sequelize.col('updated_at')), 'last_updated']],
      where,
      raw: true
    });
    return row ? row.last_updated : null;
  }
}

module.exports = new RuleRepository();
