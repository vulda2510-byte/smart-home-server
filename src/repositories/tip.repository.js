'use strict';
const { Op } = require('sequelize');
const { sequelize, Tip, Category, User, TipCategory } = require('../models');

/**
 * Truy vấn cho module Tips.
 *
 * Cấu trúc bám đúng recipe.repository (cùng chữ ký findAll(filters, scope),
 * cùng cách phân trang, cùng kiểu ghi "replace" cho bảng nối) để hai module đọc
 * như một. Điểm khác duy nhất là Tips KHÔNG có bộ lọc cấp gói: theo ma trận
 * quyền, mọi người - kể cả khách - đều xem được tip đã xuất bản.
 */
class TipRepository {
  constructor() {
    // Include dùng cho cả danh sách lẫn trang chi tiết: Tips không có dữ liệu
    // con nhiều tầng như Recipes nên một bộ include là đủ.
    this.detailIncludes = [
      {
        model: Category,
        as: 'categories',
        through: { attributes: [] }
      },
      {
        model: User,
        as: 'author',
        attributes: ['id', 'username', 'email']
      }
    ];
  }

  create(data, transaction = null) {
    return Tip.create(data, { transaction });
  }

  // Tip cha + bảng nối danh mục luôn ghi trong CÙNG một transaction.
  async runInTransaction(handler) {
    return sequelize.transaction(handler);
  }

  async findById(id) {
    return Tip.findOne({ where: { id }, include: this.detailIncludes });
  }

  async findBySlug(slug) {
    return Tip.findOne({ where: { slug }, include: this.detailIncludes });
  }

  // Kiểm tra trùng slug mà không kéo theo include.
  async findIdBySlug(slug) {
    return Tip.findOne({ where: { slug }, attributes: ['id', 'slug'] });
  }

  /**
   * Danh sách tip có phân trang.
   *
   * `scope` do service dựng từ quyền người xem và KHÔNG nhận trực tiếp từ query
   * string - khách không thể tự xem bản nháp bằng cách thêm ?status=draft.
   */
  async findAll(filters = {}, scope = {}) {
    const {
      page = 1,
      limit = 6,
      search = '',
      category = '',
      sort = 'newest'
    } = filters;

    const whereCondition = {};

    // 1. Phạm vi bắt buộc (do service quyết định).
    if (scope.status) whereCondition.status = scope.status;
    if (scope.userId) whereCondition.user_id = scope.userId;
    if (scope.isFeatured !== undefined) whereCondition.is_featured = scope.isFeatured;

    /**
     * Tác giả phải nhìn thấy BẢN NHÁP CỦA CHÍNH MÌNH ngay trong danh sách công
     * khai, nếu không họ không có đường nào tìm lại bài chưa xuất bản.
     * Cùng một quy tắc với recipe.repository và contest.repository.
     */
    if (scope.publishedOrOwnedBy) {
      whereCondition[Op.and] = [
        ...(whereCondition[Op.and] || []),
        {
          [Op.or]: [
            { status: Tip.STATUS.PUBLISHED },
            { user_id: scope.publishedOrOwnedBy }
          ]
        }
      ];
    }

    // 2. Tìm kiếm: tiêu đề, nội dung và TÁC GIẢ.
    //    Subquery IN thay vì JOIN để không nhân bản dòng làm hỏng count/limit.
    //    sequelize.escape() lo phần chống SQL injection.
    if (search) {
      const like = sequelize.escape(`%${search}%`);
      whereCondition[Op.or] = [
        { title: { [Op.like]: `%${search}%` } },
        { content: { [Op.like]: `%${search}%` } },
        sequelize.literal(
          '`Tip`.`user_id` IN (SELECT u.id FROM users u ' +
          'LEFT JOIN user_profiles up ON up.user_id = u.id ' +
          `WHERE u.deleted_at IS NULL AND (u.username LIKE ${like} ` +
          `OR up.first_name LIKE ${like} OR up.last_name LIKE ${like}))`
        )
      ];
    }

    // 3. Phân trang.
    const parsedLimit = parseInt(limit, 10);
    const parsedPage = parseInt(page, 10);
    const offset = (parsedPage - 1) * parsedLimit;

    // 4. Sắp xếp.
    let orderClause;
    switch (sort) {
      case 'oldest':
        orderClause = [['created_at', 'ASC']];
        break;
      case 'featured':
        // Tip nổi bật lên trước, trong cùng nhóm thì bài mới hơn đứng trên.
        orderClause = [['is_featured', 'DESC'], ['created_at', 'DESC']];
        break;
      case 'newest':
      default:
        orderClause = [['created_at', 'DESC']];
        break;
    }

    // 5. Lọc theo danh mục (slug lấy từ bảng categories dùng chung).
    const categoryInclude = {
      model: Category,
      as: 'categories',
      through: { attributes: [] }
    };
    if (category) {
      categoryInclude.where = { slug: category };
    }

    return Tip.findAndCountAll({
      where: whereCondition,
      limit: parsedLimit,
      offset,
      order: orderClause,
      include: [
        categoryInclude,
        {
          model: User,
          as: 'author',
          attributes: ['id', 'username', 'email']
        }
      ],
      distinct: true // bắt buộc khi dùng limit/offset kèm include N-N
    });
  }

  // Danh sách tip của một người dùng (trang Profile > My Tips).
  async findByUser(userId) {
    return Tip.findAll({
      where: { user_id: userId },
      include: this.detailIncludes,
      order: [['created_at', 'DESC']]
    });
  }

  async countByUser(userId) {
    return Tip.count({ where: { user_id: userId } });
  }

  async update(id, data, transaction = null) {
    await Tip.update(data, { where: { id }, transaction });
    return transaction ? null : this.findById(id);
  }

  // Ghi lại toàn bộ danh mục của tip theo kiểu "replace": xoá hết rồi ghi lại
  // đúng danh sách client gửi lên - không cần diff, không để lại dòng mồ côi.
  async replaceCategories(tipId, categoryIds, transaction) {
    await TipCategory.destroy({ where: { tip_id: tipId }, transaction });
    if (!categoryIds || categoryIds.length === 0) return [];

    return TipCategory.bulkCreate(
      categoryIds.map(categoryId => ({ tip_id: tipId, category_id: categoryId })),
      { transaction }
    );
  }

  /**
   * Xoá tip kèm dữ liệu con trong một transaction.
   * `tips` là bảng paranoid nên bản thân tip chỉ soft-delete, còn bảng nối
   * (không paranoid) phải dọn tay để không còn dòng trỏ vào tip đã xoá.
   */
  async deleteWithChildren(tipId) {
    return this.runInTransaction(async (t) => {
      await TipCategory.destroy({ where: { tip_id: tipId }, transaction: t });
      const deleted = await Tip.destroy({ where: { id: tipId }, transaction: t });
      return deleted > 0;
    });
  }

  // ------------------------------------------------------------------
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.2)
  //
  //     CHỈ LƯU TRỮ, không quyết định gì (Bước 6 của đề bài). Khi nào gọi hàm
  //     nào là việc của tipLifecycle.adapter.
  // ------------------------------------------------------------------

  /** Nạp một bài KỂ CẢ khi đã xoá mềm - Thùng rác chỉ chứa những dòng như thế. */
  async findByIdIncludingDeleted(id) {
    return Tip.findByPk(id, { paranoid: false });
  }

  /** Đọc NHIỀU mẹo theo id, kể cả dòng đã xoá mềm - một truy vấn cho cả trang. */
  async findByIdsIncludingDeleted(ids) {
    if (!ids || !ids.length) return [];
    return Tip.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
  }

  /**
   * Ghi trạng thái vòng đời lên MỘT bản ghi đã nạp sẵn.
   *
   * Dùng instance.update chứ không dùng Tip.update(where): câu lệnh update theo
   * điều kiện tự chèn "deleted_at IS NULL" trên model paranoid, nên không bao
   * giờ chạm được vào bài đang nằm trong Thùng rác.
   */
  async saveLifecycleState(entity, patch, options = {}) {
    return entity.update(patch, { transaction: options.transaction });
  }

  /**
   * Vào Thùng rác: CHỈ xoá mềm bài, GIỮ NGUYÊN bảng nối `tip_categories`.
   *
   * Khác hẳn deleteWithChildren ở trên - và đây là điểm mấu chốt. `tip_categories`
   * KHÔNG paranoid, nên xoá nó là xoá thật: một bài được khôi phục sau đó sẽ mất
   * sạch danh mục, và "khôi phục" trở thành lời nói dối. Bảng nối chỉ được dọn ở
   * bước xoá vĩnh viễn, khi đã thật sự không còn đường quay lại.
   *
   * Dòng nối trỏ tới bài đã xoá mềm không gây rò rỉ: mọi truy vấn công khai đọc
   * qua `tips` (paranoid) nên bài đó đã biến mất khỏi mọi danh sách và bộ đếm.
   */
  async softDelete(id, options = {}) {
    return Tip.destroy({ where: { id }, transaction: options.transaction });
  }

  async restoreRow(id, options = {}) {
    return Tip.restore({ where: { id }, transaction: options.transaction });
  }

  /** XOÁ THẬT, kèm bảng nối. Chỉ engine gọi, sau khi adapter đã đồng ý. */
  async hardDeleteWithChildren(id, options = {}) {
    await TipCategory.destroy({ where: { tip_id: id }, transaction: options.transaction });
    return Tip.destroy({ where: { id }, force: true, transaction: options.transaction });
  }

  /** Danh sách theo trạng thái vòng đời - phục vụ Thùng rác. */
  async findByLifecycleState(state, { userId = null } = {}) {
    const where = { lifecycle_state: state };
    if (userId) where.user_id = userId;
    return Tip.findAll({ where, paranoid: false, order: [['updated_at', 'DESC']] });
  }
}

module.exports = new TipRepository();
