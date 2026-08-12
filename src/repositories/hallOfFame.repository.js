'use strict';
const { Op } = require('sequelize');
const {
  sequelize, ContestWinner, Contest, ContestCategory, ContestSubmission,
  Category, User, UserProfile
} = require('../models');

/**
 * TẦNG TRUY VẤN của Hall of Fame (Sprint 5 Extension).
 *
 * ĐỌC/GHI ĐÚNG MỘT BẢNG: `contest_winners`. Không có bảng hall_of_fame thứ hai,
 * nên không thể có hai bản ghi người thắng lệch nhau - đúng yêu cầu "The source
 * of truth remains contest_winners. Never duplicate winner data."
 *
 * Cấu trúc bám đúng contest.repository: cùng chữ ký findAll(filters, scope),
 * `scope` do service dựng từ quyền người xem (KHÔNG lấy trực tiếp từ query
 * string), cùng cách phân trang bằng findAndCountAll + distinct.
 */
class HallOfFameRepository {
  /**
   * Người thắng + hồ sơ (avatar / tên hiển thị) + cuộc thi + bài dự thi.
   * Dùng chung cho cả trang quản trị lẫn trang công khai để hai nơi không bao
   * giờ dựng ra hai hình dạng dữ liệu khác nhau.
   */
  get detailIncludes() {
    return [
      {
        model: User, as: 'user', attributes: ['id', 'username', 'email'],
        include: [{
          model: UserProfile, as: 'profile',
          attributes: ['first_name', 'last_name', 'avatar_url'], required: false
        }]
      },
      {
        model: Contest, as: 'contest',
        attributes: ['id', 'title', 'slug', 'status', 'publish_status', 'start_date', 'end_date'],
        include: [{
          model: Category, as: 'categories', attributes: ['id', 'name', 'slug'],
          through: { attributes: [] }, required: false
        }]
      },
      { model: ContestSubmission, as: 'submission', attributes: ['id', 'title', 'image_url'] },
      { model: User, as: 'revoker', attributes: ['id', 'username'], required: false }
    ];
  }

  /**
   * Danh sách có tìm kiếm / lọc / phân trang.
   *
   * `scope` là phần BẮT BUỘC do service áp đặt (trang công khai luôn bị ép
   * status=active + is_public=true); `filters` là phần người dùng chọn và chỉ
   * được THU HẸP thêm, không bao giờ nới rộng quyền.
   */
  async findAll(filters = {}, scope = {}) {
    const {
      page = 1, limit = 20, search = '', rank = '', year = '',
      category = '', featured = '', visibility = '', contestId = '', sort = 'showcase'
    } = filters;

    const where = {};

    // --- Phạm vi bắt buộc (service quyết định, client không đặt được) ---
    if (scope.status) where.status = scope.status;
    if (scope.isPublic !== undefined) where.is_public = scope.isPublic;

    // --- Bộ lọc người dùng chọn ---
    if (rank) where.rank = parseInt(rank, 10);
    if (contestId) where.contest_id = contestId;
    if (featured === 'true' || featured === true) where.is_featured = true;
    if (featured === 'false' || featured === false) where.is_featured = false;

    // Public / Hidden / Revoked - CHỈ trang quản trị dùng (trang công khai đã
    // bị scope ép cứng ở trên nên bộ lọc này không thể lộ bản ẩn ra ngoài).
    if (scope.allowVisibilityFilter) {
      if (visibility === 'public') { where.is_public = true; where.status = ContestWinner.STATUS.ACTIVE; }
      if (visibility === 'hidden') { where.is_public = false; where.status = ContestWinner.STATUS.ACTIVE; }
      if (visibility === 'revoked') where.status = ContestWinner.STATUS.REVOKED;
    }

    /**
     * Tìm kiếm: tên cuộc thi, tên người thắng, giải thưởng, câu chuyện.
     * Dùng subquery IN thay vì JOIN cho phần người dùng - JOIN sẽ nhân bản
     * dòng và làm hỏng cả count lẫn limit (cùng bài học với contest.repository).
     */
    if (search) {
      const like = sequelize.escape(`%${search}%`);
      where[Op.or] = [
        { prize: { [Op.like]: `%${search}%` } },
        { story: { [Op.like]: `%${search}%` } },
        { award_description: { [Op.like]: `%${search}%` } },
        sequelize.literal(
          '`ContestWinner`.`contest_id` IN (SELECT c.id FROM contests c '
          + `WHERE c.deleted_at IS NULL AND c.title LIKE ${like})`
        ),
        sequelize.literal(
          '`ContestWinner`.`user_id` IN (SELECT u.id FROM users u '
          + 'LEFT JOIN user_profiles up ON up.user_id = u.id '
          + `WHERE u.deleted_at IS NULL AND (u.username LIKE ${like} `
          + `OR u.email LIKE ${like} `
          + `OR up.first_name LIKE ${like} OR up.last_name LIKE ${like}))`
        )
      ];
    }

    // Năm: tính trên NGÀY TRAO GIẢI (created_at) - đó là mốc mà Hall of Fame
    // trưng bày, không phải ngày cuộc thi bắt đầu.
    if (year) {
      const y = parseInt(year, 10);
      where.created_at = {
        [Op.gte]: new Date(Date.UTC(y, 0, 1)),
        [Op.lt]: new Date(Date.UTC(y + 1, 0, 1))
      };
    }

    // Danh mục: lọc qua bảng nối của CUỘC THI, vẫn bằng subquery IN để giữ
    // đúng số dòng khi phân trang.
    if (category) {
      const catLike = sequelize.escape(String(category));
      where[Op.and] = [
        ...(where[Op.and] || []),
        sequelize.literal(
          '`ContestWinner`.`contest_id` IN (SELECT cc.contest_id FROM contest_categories cc '
          + 'JOIN categories cat ON cat.id = cc.category_id '
          + `WHERE cat.slug = ${catLike})`
        )
      ];
    }

    const parsedLimit = parseInt(limit, 10);
    const offset = (parseInt(page, 10) - 1) * parsedLimit;

    // Mặc định 'showcase': nổi bật lên đầu, rồi tới thứ tự admin sắp, rồi hạng,
    // rồi mới nhất. Đây là thứ tự trang công khai cần, và trang quản trị dùng
    // chung để cái admin thấy đúng là cái khách sẽ thấy.
    let order;
    switch (sort) {
      case 'newest': order = [['created_at', 'DESC']]; break;
      case 'oldest': order = [['created_at', 'ASC']]; break;
      case 'rank': order = [['rank', 'ASC'], ['created_at', 'DESC']]; break;
      case 'showcase':
      default:
        order = [
          ['is_featured', 'DESC'],
          ['display_order', 'ASC'],
          ['rank', 'ASC'],
          ['created_at', 'DESC']
        ];
        break;
    }

    return ContestWinner.findAndCountAll({
      where,
      include: this.detailIncludes,
      order,
      limit: parsedLimit,
      offset,
      distinct: true
    });
  }

  async findById(id) {
    return ContestWinner.findOne({ where: { id }, include: this.detailIncludes });
  }

  async update(id, data) {
    await ContestWinner.update(data, { where: { id } });
    return this.findById(id);
  }

  /** Thẻ tóm tắt trang quản trị - một truy vấn nhóm thay vì năm lần COUNT. */
  async summarize() {
    const [byStatus, featured, hidden, total] = await Promise.all([
      ContestWinner.findAll({
        attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
        group: ['status'],
        raw: true
      }),
      ContestWinner.count({ where: { is_featured: true, status: ContestWinner.STATUS.ACTIVE } }),
      ContestWinner.count({ where: { is_public: false, status: ContestWinner.STATUS.ACTIVE } }),
      ContestWinner.count()
    ]);

    const statusMap = {};
    byStatus.forEach(r => { statusMap[r.status] = Number(r.total) || 0; });

    return {
      total,
      active: statusMap[ContestWinner.STATUS.ACTIVE] || 0,
      revoked: statusMap[ContestWinner.STATUS.REVOKED] || 0,
      featured,
      hidden
    };
  }

  /** Các năm thực sự có giải - dựng dropdown "Year" từ dữ liệu thật. */
  async findAwardYears() {
    const rows = await ContestWinner.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.fn('YEAR', sequelize.col('created_at'))), 'year']],
      order: [[sequelize.literal('year'), 'DESC']],
      raw: true
    });
    return rows.map(r => Number(r.year)).filter(Boolean);
  }
}

module.exports = new HallOfFameRepository();
