'use strict';
const { Op } = require('sequelize');
// ContestWinner: chỉ để ĐẾM xem một bài dự thi có phải bản ghi trao giải không.
// Repository không đụng vào bảng vàng, chỉ đọc.
const { sequelize, ContestSubmission, Contest, User, ContestWinner } = require('../models');

/**
 * TẦNG TRUY VẤN DUY NHẤT của bài dự thi (Contest Entries).
 *
 * Cấu trúc bám đúng recipe/tip/contest repository: cùng chữ ký
 * findAll(filters, scope), cùng cách phân trang, cùng deleteWithChildren.
 *
 * `scope` do service dựng từ quyền người xem và KHÔNG nhận trực tiếp từ query
 * string - nhờ vậy khách không thể tự xem bài chờ duyệt bằng ?status=pending.
 */
class ContestSubmissionRepository {
  constructor() {
    this.detailIncludes = [
      { model: User, as: 'user', attributes: ['id', 'username', 'email'] },
      {
        model: Contest,
        as: 'contest',
        attributes: ['id', 'title', 'slug', 'status', 'publish_status', 'end_date', 'author_id', 'is_banned']
      }
    ];
  }

  async runInTransaction(handler) {
    return sequelize.transaction(handler);
  }

  async findAll(filters = {}, scope = {}) {
    const { page = 1, limit = 12, search = '', sort = 'newest' } = filters;

    const whereCondition = {};

    // 1. Phạm vi bắt buộc do service quyết định (không lấy từ client).
    if (scope.contestId) whereCondition.contest_id = scope.contestId;
    if (scope.userId) whereCondition.user_id = scope.userId;
    if (scope.status) whereCondition.status = scope.status;

    /**
     * Người xem thường chỉ thấy bài ĐÃ DUYỆT, nhưng phải thấy BÀI CỦA CHÍNH
     * MÌNH ở mọi trạng thái (nếu không họ không biết bài mình đang chờ duyệt
     * hay đã bị từ chối).
     */
    if (scope.approvedOrOwnedBy) {
      whereCondition[Op.and] = [
        ...(whereCondition[Op.and] || []),
        {
          [Op.or]: [
            { status: ContestSubmission.STATUS.APPROVED },
            { user_id: scope.approvedOrOwnedBy }
          ]
        }
      ];
    }

    // 2. Tìm kiếm: tiêu đề, nội dung và TÁC GIẢ bài dự thi.
    //    Subquery IN thay vì JOIN để không nhân bản dòng làm hỏng count/limit.
    if (search) {
      const like = sequelize.escape(`%${search}%`);
      whereCondition[Op.or] = [
        { title: { [Op.like]: `%${search}%` } },
        { content: { [Op.like]: `%${search}%` } },
        sequelize.literal(
          '`ContestSubmission`.`user_id` IN (SELECT u.id FROM users u ' +
          'LEFT JOIN user_profiles up ON up.user_id = u.id ' +
          `WHERE u.deleted_at IS NULL AND (u.username LIKE ${like} ` +
          `OR up.first_name LIKE ${like} OR up.last_name LIKE ${like}))`
        )
      ];
    }

    const parsedLimit = parseInt(limit, 10);
    const offset = (parseInt(page, 10) - 1) * parsedLimit;

    const orderClause = sort === 'oldest'
      ? [['created_at', 'ASC']]
      : [['created_at', 'DESC']];

    // Lọc theo cuộc thi cụ thể ở trang quản trị (theo tiêu đề cuộc thi).
    const contestInclude = {
      model: Contest,
      as: 'contest',
      attributes: ['id', 'title', 'slug', 'status', 'publish_status', 'end_date', 'author_id', 'is_banned'],
      required: !!scope.contestTitle
    };
    if (scope.contestTitle) {
      contestInclude.where = { title: { [Op.like]: `%${scope.contestTitle}%` } };
    }

    return ContestSubmission.findAndCountAll({
      where: whereCondition,
      limit: parsedLimit,
      offset,
      order: orderClause,
      include: [
        { model: User, as: 'user', attributes: ['id', 'username', 'email'] },
        contestInclude
      ],
      distinct: true
    });
  }

  async findById(id) {
    return ContestSubmission.findOne({ where: { id }, include: this.detailIncludes });
  }

  // Bài dự thi CHƯA XOÁ của một người trong một cuộc thi.
  // Dùng cho quy tắc "một người một bài mỗi cuộc thi" - xem ghi chú ở migration
  // 20260731000012 về việc vì sao không dùng UNIQUE ở tầng DB.
  async findByContestAndUser(contestId, userId) {
    return ContestSubmission.findOne({
      where: { contest_id: contestId, user_id: userId }
    });
  }

  async findByUser(userId) {
    return ContestSubmission.findAll({
      where: { user_id: userId },
      include: this.detailIncludes,
      order: [['created_at', 'DESC']]
    });
  }

  async countByContest(contestId, status = null) {
    const where = { contest_id: contestId };
    if (status) where.status = status;
    return ContestSubmission.count({ where });
  }

  async create(data, transaction = null) {
    return ContestSubmission.create(data, { transaction });
  }

  async update(id, data, transaction = null) {
    await ContestSubmission.update(data, { where: { id }, transaction });
    return transaction ? null : this.findById(id);
  }

  /**
   * Xoá bài dự thi (soft delete).
   * Bảng contest_winners trỏ tới submission_id nhưng Sprint 5 mới quản lý vòng
   * đời trao giải, nên ở đây KHÔNG đụng tới nó - soft delete giữ nguyên dòng
   * nên khoá ngoại vẫn hợp lệ.
   */
  async softDelete(id, options = {}) {
    const deleted = await ContestSubmission.destroy({
      where: { id }, transaction: options.transaction
    });
    return deleted > 0;
  }

  // ------------------------------------------------------------------
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.6)
  //
  //     CHỈ LƯU TRỮ. Quyết định KHI NÀO là của contestEntryLifecycle.adapter.
  //
  //     KHÔNG có hardDelete(): contest_winners.submission_id trỏ tới bảng này
  //     bằng khoá ngoại ON DELETE SET NULL, nên xoá cứng một bài dự thi sẽ âm
  //     thầm cắt đứt liên kết của một bản ghi trao giải. Không viết hàm đó ra
  //     là cách chắc chắn nhất để không ai lỡ gọi nó.
  // ------------------------------------------------------------------

  async findByIdIncludingDeleted(id) {
    return ContestSubmission.findByPk(id, { paranoid: false });
  }

  /** Đọc NHIỀU bài dự thi theo id, kể cả dòng đã xoá mềm - một truy vấn cho cả trang. */
  async findByIdsIncludingDeleted(ids) {
    if (!ids || !ids.length) return [];
    return ContestSubmission.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
  }

  async saveLifecycleState(entity, patch, options = {}) {
    return entity.update(patch, { transaction: options.transaction });
  }

  async restoreRow(id, options = {}) {
    return ContestSubmission.restore({ where: { id }, transaction: options.transaction });
  }

  /** Bài dự thi này có đang là một bản ghi trao giải không. */
  async countWinnerRecords(id) {
    return ContestWinner.count({ where: { submission_id: id } });
  }

  async findByLifecycleState(state) {
    return ContestSubmission.findAll({
      where: { lifecycle_state: state }, paranoid: false, order: [['updated_at', 'DESC']]
    });
  }
}

module.exports = new ContestSubmissionRepository();
