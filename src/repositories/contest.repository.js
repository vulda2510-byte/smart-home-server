'use strict';
const { Op } = require('sequelize');
const {
  sequelize, Contest, ContestCategory, ContestSubmission, ContestWinner,
  Category, User, UserProfile, Comment, Like
} = require('../models');

/**
 * TẦNG TRUY VẤN DUY NHẤT của module Contest.
 *
 * Cấu trúc bám đúng recipe.repository / tip.repository: cùng chữ ký
 * findAll(filters, scope), cùng cách phân trang, cùng kiểu ghi "replace" cho
 * bảng nối, cùng deleteWithChildren.
 *
 * `scope` do service dựng từ quyền người xem và KHÔNG nhận trực tiếp từ query
 * string - nhờ vậy khách không thể tự xem bản nháp bằng ?publish_status=draft.
 */
class ContestRepository {
  constructor() {
    this.listIncludes = [
      { model: User, as: 'author', attributes: ['id', 'username', 'email', 'role'] },
      { model: Category, as: 'categories', through: { attributes: [] } }
    ];
  }

  async runInTransaction(handler) {
    return sequelize.transaction(handler);
  }

  async findAll(filters = {}, scope = {}) {
    const {
      page = 1, limit = 6, search = '', category = '', sort = 'newest'
    } = filters;

    const whereCondition = {};

    /**
     * CUỘC THI BỊ KHOÁ.
     *
     * Mặc định luôn ẩn - đây là hành vi công khai vốn có. Chỉ khi service nói
     * rõ `includeBanned` (chỉ admin) thì bộ lọc mới được gỡ, và khi đó admin có
     * thể lọc riêng theo `isBanned`.
     *
     * Trước đây `is_banned: false` bị ghi cứng ngay trong đối tượng where, nên
     * findAllForAdmin - vốn dùng chung findAll này - KHÔNG THỂ nào liệt kê được
     * cuộc thi đã khoá, và trang quản trị không có cách nào mở khoá chúng.
     */
    if (scope.isBanned !== undefined) {
      whereCondition.is_banned = scope.isBanned;
    } else if (!scope.includeBanned) {
      whereCondition.is_banned = false;
    }

    // 1. Phạm vi bắt buộc do service quyết định (không lấy từ client).
    if (scope.publishStatus) whereCondition.publish_status = scope.publishStatus;
    if (scope.userId) whereCondition.author_id = scope.userId;
    if (scope.authorId) whereCondition.author_id = scope.authorId;
    if (scope.status) whereCondition.status = scope.status;
    if (scope.type) whereCondition.type = scope.type;
    if (scope.scale) whereCondition.scale = scope.scale;
    if (scope.isFeatured !== undefined) whereCondition.is_featured = scope.isFeatured;

    // Lọc theo CHỦ CUỘC THI (trang quản trị nhập tên đăng nhập / email).
    // Subquery IN, cùng khuôn với phần tìm kiếm bên dưới, để không nhân bản dòng.
    if (scope.ownerSearch) {
      const ownerLike = sequelize.escape(`%${scope.ownerSearch}%`);
      whereCondition[Op.and] = [
        ...(whereCondition[Op.and] || []),
        sequelize.literal(
          '`Contest`.`author_id` IN (SELECT u.id FROM users u ' +
          'LEFT JOIN user_profiles up ON up.user_id = u.id ' +
          `WHERE u.deleted_at IS NULL AND (u.username LIKE ${ownerLike} ` +
          `OR u.email LIKE ${ownerLike} ` +
          `OR up.first_name LIKE ${ownerLike} OR up.last_name LIKE ${ownerLike}))`
        )
      ];
    }

    /**
     * Tác giả phải nhìn thấy BẢN NHÁP CỦA CHÍNH MÌNH ngay trong danh sách công
     * khai (nếu không họ không có đường nào tìm lại bài chưa xuất bản).
     * Điều kiện: đã xuất bản HOẶC do chính mình viết.
     */
    if (scope.publishedOrOwnedBy) {
      whereCondition[Op.and] = [
        ...(whereCondition[Op.and] || []),
        {
          [Op.or]: [
            { publish_status: Contest.PUBLISH_STATUS.PUBLISHED },
            { author_id: scope.publishedOrOwnedBy }
          ]
        }
      ];
    }

    // 2. Tìm kiếm: tiêu đề, mô tả, thể lệ, địa điểm và TÁC GIẢ.
    //    Subquery IN thay vì JOIN để không nhân bản dòng làm hỏng count/limit.
    if (search) {
      const like = sequelize.escape(`%${search}%`);
      whereCondition[Op.or] = [
        { title: { [Op.like]: `%${search}%` } },
        { description: { [Op.like]: `%${search}%` } },
        { rules: { [Op.like]: `%${search}%` } },
        { location: { [Op.like]: `%${search}%` } },
        sequelize.literal(
          '`Contest`.`author_id` IN (SELECT u.id FROM users u ' +
          'LEFT JOIN user_profiles up ON up.user_id = u.id ' +
          `WHERE u.deleted_at IS NULL AND (u.username LIKE ${like} ` +
          `OR up.first_name LIKE ${like} OR up.last_name LIKE ${like}))`
        )
      ];
    }

    // 3. Phân trang.
    const parsedLimit = parseInt(limit, 10);
    const offset = (parseInt(page, 10) - 1) * parsedLimit;

    // 4. Sắp xếp (4 lựa chọn theo đề bài).
    let orderClause;
    switch (sort) {
      case 'oldest':
        orderClause = [['created_at', 'ASC']];
        break;
      case 'closing_soon':
        // Sắp đóng nhất lên đầu. Cuộc thi KHÔNG có hạn chót phải xuống cuối,
        // nếu không MySQL xếp NULL lên trước và danh sách trông như sai.
        orderClause = [
          [sequelize.literal('`Contest`.`end_date` IS NULL'), 'ASC'],
          ['end_date', 'ASC']
        ];
        break;
      case 'recently_updated':
        orderClause = [['updated_at', 'DESC']];
        break;
      case 'newest':
      default:
        orderClause = [['created_at', 'DESC']];
        break;
    }

    // 5. Lọc theo danh mục (slug lấy từ bảng categories dùng chung).
    const categoryInclude = {
      model: Category, as: 'categories', through: { attributes: [] }
    };
    if (category) categoryInclude.where = { slug: category };

    return Contest.findAndCountAll({
      where: whereCondition,
      limit: parsedLimit,
      offset,
      order: orderClause,
      include: [
        { model: User, as: 'author', attributes: ['id', 'username', 'email', 'role'] },
        categoryInclude
      ],
      distinct: true // bắt buộc khi dùng limit/offset kèm include N-N
    });
  }

  // Hỗ trợ tra cứu bằng ID hoặc Slug (giữ nguyên hành vi vốn có của module).
  async findById(idOrSlug) {
    return Contest.findOne({
      where: {
        [Op.or]: [
          { id: idOrSlug },
          { slug: idOrSlug }
        ]
      },
      include: [
        { model: User, as: 'author', attributes: ['id', 'username', 'email', 'role'] },
        { model: Category, as: 'categories', through: { attributes: [] } }
        // KHÔNG kèm submissions / winners ở đây.
        //
        // Hai lý do:
        //  1. Sprint 1 chỉ làm CRUD cuộc thi - trang chi tiết và các đường ghi
        //     đều không cần tới chúng, kéo thêm chỉ tốn truy vấn.
        //  2. Bảng `contest_submissions` hiện CHƯA có các cột mà model khai báo
        //     (title, image_url, content...), nên include vào là lỗi
        //     "Unknown column 'submissions.title'". Sprint 2 (Submission System)
        //     sẽ chuẩn hoá lại bảng này rồi mới nối vào.
      ]
    });
  }

  // Kiểm tra trùng slug mà không kéo theo include.
  async findIdBySlug(slug) {
    return Contest.findOne({ where: { slug }, attributes: ['id', 'slug'] });
  }

  // Danh sách cuộc thi của một người dùng (kể cả bản nháp).
  async findByAuthor(userId) {
    return Contest.findAll({
      where: { author_id: userId },
      include: this.listIncludes,
      order: [['created_at', 'DESC']]
    });
  }

  // ------------------------------------------------------------------
  // Số liệu cho Contest User Center (Sprint 3).
  //
  // Tất cả đều nhận vào danh sách contest_id CỦA CHÍNH NGƯỜI DÙNG (do service
  // lấy từ findByAuthor) - repository không bao giờ tự quét toàn site.
  //
  // Gom theo lô thay vì đếm từng cuộc thi một để tránh N+1: trang "My Contests"
  // có bao nhiêu thẻ cũng chỉ tốn đúng ba truy vấn tổng hợp.
  // ------------------------------------------------------------------

  /** [{ contest_id, status, total }] - số bài dự thi theo từng trạng thái duyệt. */
  async aggregateSubmissionsByContest(contestIds = []) {
    if (contestIds.length === 0) return [];
    return ContestSubmission.findAll({
      attributes: [
        'contest_id',
        'status',
        [sequelize.fn('COUNT', sequelize.col('id')), 'total']
      ],
      where: { contest_id: { [Op.in]: contestIds } },
      group: ['contest_id', 'status'],
      raw: true
    });
  }

  /**
   * [{ contest_id, participants }] - số NGƯỜI dự thi (khác số BÀI dự thi).
   * Phải là một truy vấn riêng: DISTINCT user_id không gộp được vào truy vấn
   * nhóm theo status ở trên mà vẫn cho ra con số đúng.
   */
  async countParticipantsByContest(contestIds = []) {
    if (contestIds.length === 0) return [];
    return ContestSubmission.findAll({
      attributes: [
        'contest_id',
        [sequelize.fn('COUNT', sequelize.fn('DISTINCT', sequelize.col('user_id'))), 'participants']
      ],
      where: { contest_id: { [Op.in]: contestIds } },
      group: ['contest_id'],
      raw: true
    });
  }

  /**
   * ID (không trùng) của mọi người đã nộp bài vào cuộc thi này.
   *
   * Dùng để dựng danh sách người nhận Contest Winner Announcement (Sprint 5):
   * "Contest participants" - repository chỉ trả về ID thô, việc quyết định ai
   * nhận thông báo gì là việc của service.
   */
  async findParticipantUserIds(contestId) {
    const rows = await ContestSubmission.findAll({
      attributes: [[sequelize.fn('DISTINCT', sequelize.col('user_id')), 'user_id']],
      where: { contest_id: contestId },
      raw: true
    });
    return rows.map(r => r.user_id).filter(Boolean);
  }

  /** [{ contest_id, winners }] - đã chốt giải hay chưa. */
  async countWinnersByContest(contestIds = []) {
    if (contestIds.length === 0) return [];
    return ContestWinner.findAll({
      attributes: [
        'contest_id',
        [sequelize.fn('COUNT', sequelize.col('id')), 'winners']
      ],
      where: { contest_id: { [Op.in]: contestIds } },
      group: ['contest_id'],
      raw: true
    });
  }

  /**
   * Số liệu tổng cho thẻ tóm tắt của trang Contest Management.
   *
   * Hai truy vấn GROUP BY + hai truy vấn COUNT có điều kiện, thay vì tám lần
   * COUNT riêng lẻ. Đây là số liệu TOÀN SITE và chỉ được gọi từ nhánh admin của
   * service (contestService.getAdminSummary tự chặn quyền trước khi gọi).
   */
  async summarizeForAdmin() {
    const [byPublish, byStatus, banned, featured, total] = await Promise.all([
      Contest.findAll({
        attributes: ['publish_status', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
        group: ['publish_status'],
        raw: true
      }),
      Contest.findAll({
        attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
        group: ['status'],
        raw: true
      }),
      Contest.count({ where: { is_banned: true } }),
      Contest.count({ where: { is_featured: true } }),
      Contest.count()
    ]);

    return { byPublish, byStatus, banned, featured, total };
  }

  /**
   * Đặt trạng thái khoá một cách TƯỜNG MINH (ban = true/false).
   *
   * Khác với toggleBanContest() ở dưới: thao tác hàng loạt không dùng được kiểu
   * "đảo trạng thái" vì mỗi cuộc thi trong lô đang ở một trạng thái khác nhau -
   * bấm "Ban" sẽ vô tình MỞ KHOÁ những cuộc thi đang bị khoá.
   */
  async setBanState(id, banned, banReason = null) {
    const contest = await Contest.findByPk(id);
    if (!contest) return null;
    contest.is_banned = !!banned;
    contest.ban_reason = banned ? banReason : null;
    await contest.save();
    return contest;
  }

  /** Số lần NGƯỜI DÙNG này được trao giải (thẻ "Wins" ở trang Overview). */
  async countWinsByUser(userId) {
    if (!userId) return 0;
    return ContestWinner.count({ where: { user_id: userId } });
  }

  /**
   * Tăng lượt xem một cuộc thi.
   * UPDATE nguyên tử (`view_count = view_count + 1`) chứ không đọc-rồi-ghi, để
   * hai người xem cùng lúc không ghi đè lên nhau.
   */
  async incrementViewCount(contestId) {
    await Contest.increment('view_count', { by: 1, where: { id: contestId } });
  }

  async create(data, transaction = null) {
    return Contest.create(data, { transaction });
  }

  async update(id, data, transaction = null) {
    await Contest.update(data, { where: { id }, transaction });
    return transaction ? null : this.findById(id);
  }

  // Ghi lại danh mục theo kiểu "replace": xoá hết rồi ghi lại đúng danh sách
  // client gửi lên - không cần diff, không để lại dòng mồ côi.
  async replaceCategories(contestId, categoryIds, transaction) {
    await ContestCategory.destroy({ where: { contest_id: contestId }, transaction });
    if (!categoryIds || categoryIds.length === 0) return [];

    return ContestCategory.bulkCreate(
      categoryIds.map(categoryId => ({ contest_id: contestId, category_id: categoryId })),
      { transaction }
    );
  }

  /**
   * Xoá cuộc thi kèm dữ liệu con trong một transaction.
   * `contests` là bảng paranoid nên bản thân cuộc thi chỉ soft-delete; bảng nối
   * danh mục (không paranoid) phải dọn tay để không còn dòng trỏ vào bản ghi đã xoá.
   *
   * Bài dự thi và bản ghi trao giải KHÔNG bị đụng tới: chúng thuộc về người
   * tham gia, và Sprint 2/5 sẽ quyết định vòng đời của chúng.
   */
  async deleteWithChildren(contestId) {
    return this.runInTransaction(async (t) => {
      await ContestCategory.destroy({ where: { contest_id: contestId }, transaction: t });
      const deleted = await Contest.destroy({ where: { id: contestId }, transaction: t });
      // Giữ nguyên hàm cũ để không đổi hành vi của bất kỳ lối gọi nào còn lại;
      // đường xoá của Lifecycle KHÔNG đi qua đây nữa - xem softDelete() bên dưới.
      return deleted > 0;
    });
  }

  // ------------------------------------------------------------------
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.6)
  //
  //     CHỈ LƯU TRỮ. Không hàm nào ở đây quyết định KHI NÀO một cuộc thi được
  //     xoá - đó là việc của contestLifecycle.adapter.
  // ------------------------------------------------------------------

  async findByIdIncludingDeleted(id) {
    return Contest.findByPk(id, { paranoid: false });
  }

  /** Đọc NHIỀU cuộc thi theo id, kể cả dòng đã xoá mềm - một truy vấn cho cả trang. */
  async findByIdsIncludingDeleted(ids) {
    if (!ids || !ids.length) return [];
    return Contest.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
  }

  async saveLifecycleState(entity, patch, options = {}) {
    return entity.update(patch, { transaction: options.transaction });
  }

  /**
   * Vào Thùng rác: CHỈ xoá mềm cuộc thi. KHÔNG đụng một bảng con nào.
   *
   * Khác hẳn deleteWithChildren ở trên, và đây là điểm mấu chốt:
   * `contest_categories` KHÔNG có deleted_at, nên destroy trên nó là xoá THẬT -
   * một cuộc thi khôi phục sau đó sẽ mất sạch danh mục. Bài dự thi và bản ghi
   * trao giải cũng nguyên vẹn: chúng thuộc về NGƯỜI KHÁC, và đề bài đặt
   * "relationship preservation takes priority over cleanup".
   */
  async softDelete(id, options = {}) {
    return Contest.destroy({ where: { id }, transaction: options.transaction });
  }

  async restoreRow(id, options = {}) {
    return Contest.restore({ where: { id }, transaction: options.transaction });
  }

  /**
   * XOÁ THẬT. CẢNH BÁO: contest_submissions và contest_winners đều có khoá
   * ngoại ON DELETE CASCADE tới contests, nên lệnh này CUỐN THEO cả bài dự thi
   * lẫn bảng vàng. Vì thế adapter chặn purge khi còn một trong hai.
   */
  async hardDelete(id, options = {}) {
    await ContestCategory.destroy({ where: { contest_id: id }, transaction: options.transaction });
    return Contest.destroy({ where: { id }, force: true, transaction: options.transaction });
  }

  /** Đếm quan hệ - phục vụ metadata sự kiện và điều kiện của adapter. */
  async countRelations(id) {
    const [entries, winners, categories, comments, likes] = await Promise.all([
      ContestSubmission.count({ where: { contest_id: id } }),
      ContestWinner.count({ where: { contest_id: id } }),
      ContestCategory.count({ where: { contest_id: id } }),
      Comment.count({ where: { target_type: 'contest', target_id: id } }),
      Like.count({ where: { target_type: 'contest', target_id: id } })
    ]);
    return { entries, winners, categories, comments, likes };
  }

  async findByLifecycleState(state) {
    return Contest.findAll({
      where: { lifecycle_state: state }, paranoid: false, order: [['updated_at', 'DESC']]
    });
  }

  // ------------------------------------------------------------------
  // Truy vấn cho các trang cũ (chi tiết / bình luận / like).
  // Trước đây controller tự gọi thẳng Model; chuyển về đây để repository là
  // tầng DUY NHẤT chạm vào cơ sở dữ liệu.
  // ------------------------------------------------------------------

  async findCommentsForTarget(targetIds, targetType) {
    return Comment.findAll({
      where: { target_id: { [Op.in]: targetIds }, target_type: targetType },
      order: [['created_at', 'DESC']],
      raw: true
    });
  }

  async findUsersByIds(ids) {
    if (!ids || ids.length === 0) return [];
    return User.findAll({ where: { id: ids }, attributes: ['id', 'username', 'role'], raw: true });
  }

  async countLikes(targetId, targetType) {
    return Like.count({ where: { target_id: String(targetId), target_type: targetType } });
  }

  async findUserLike(userId, targetId, targetType) {
    return Like.findOne({
      where: { user_id: userId, target_id: String(targetId), target_type: targetType }
    });
  }

  async findWinnersDetailed(where = {}, contestWhere = null) {
    return ContestWinner.findAll({
      where,
      include: [
        { model: User, as: 'user', attributes: ['id', 'username', 'email'] },
        {
          model: Contest, as: 'contest',
          attributes: ['id', 'title', 'start_date', 'end_date'],
          where: contestWhere || undefined
        },
        { model: ContestSubmission, as: 'submission', attributes: ['id', 'title', 'image_url'] }
      ],
      order: [['rank', 'ASC']]
    });
  }

  async createSubmission(data) {
    return ContestSubmission.create(data);
  }

  /**
   * Một bài dự thi bất kỳ (không giới hạn cuộc thi) - dùng để phân biệt
   * "không tồn tại" với "thuộc cuộc thi khác" khi chấm giải.
   *
   * Alias phải là 'user': ContestSubmission khai báo
   * `belongsTo(User, { as: 'user' })`. Trước đây hàm này dùng alias
   * 'participant' - một alias CHƯA BAO GIỜ tồn tại - nên mọi lời gọi đều ném
   * "You've included an alias (participant), but it does not match...".
   * Hàm chưa từng được gọi nên lỗi nằm im cho tới sprint này.
   */
  async findSubmissionById(id) {
    return ContestSubmission.findOne({
      where: { id },
      include: [
        { model: User, as: 'user', attributes: ['id', 'username'] },
        { model: Contest, as: 'contest' }
      ]
    });
  }

  async getLikeCount(targetId, targetType) {
    return Like.count({ where: { target_id: targetId, target_type: targetType } });
  }

  async toggleLike(userId, targetId, targetType) {
    const existing = await Like.findOne({ where: { user_id: userId, target_id: targetId, target_type: targetType } });
    if (existing) {
      await existing.destroy();
      return { liked: false };
    }
    await Like.create({ user_id: userId, target_id: targetId, target_type: targetType });
    return { liked: true };
  }

  async addComment(data) {
    return Comment.create(data);
  }

  async getComments(targetId, targetType) {
    return Comment.findAll({
      where: { target_id: targetId, target_type: targetType, is_banned: false },
      include: [{ model: User, as: 'author', attributes: ['id', 'username', 'role'] }],
      order: [['created_at', 'DESC']]
    });
  }

  // ------------------------------------------------------------------
  // CHẤM GIẢI & TRAO GIẢI (Sprint 5)
  //
  // Dùng lại NGUYÊN VẸN bảng contest_winners có sẵn - không có bảng chấm giải
  // thứ hai. Bảng này KHÔNG paranoid nên "gỡ giải" là xoá thật.
  //
  // Lưu ý: DB không có UNIQUE(contest_id, rank) hay UNIQUE(contest_id,
  // submission_id). Hai quy tắc đó do service kiểm tra trong transaction; ở đây
  // chỉ cung cấp đúng các phép tra cứu mà service cần.
  // ------------------------------------------------------------------

  get winnerIncludes() {
    return [
      {
        model: User, as: 'user', attributes: ['id', 'username', 'email'],
        // Ảnh đại diện + tên hiển thị cho khối "Winner profile" (Contest Detail,
        // Contest Center > My Winning History). required: false vì chưa chắc
        // người thắng đã có hồ sơ.
        include: [{
          model: UserProfile, as: 'profile',
          attributes: ['first_name', 'last_name', 'avatar_url'], required: false
        }]
      },
      { model: ContestSubmission, as: 'submission', attributes: ['id', 'title', 'image_url', 'status'] }
    ];
  }

  /** Toàn bộ giải của một cuộc thi, hạng nhỏ lên trước. */
  async findWinnersByContest(contestId) {
    return ContestWinner.findAll({
      where: { contest_id: contestId },
      include: this.winnerIncludes,
      order: [['rank', 'ASC']]
    });
  }

  async findWinnerByContestAndRank(contestId, rank, transaction = null) {
    return ContestWinner.findOne({
      where: { contest_id: contestId, rank },
      transaction
    });
  }

  /** Bài dự thi này đã chiếm hạng nào trong cuộc thi chưa. */
  async findWinnerByContestAndSubmission(contestId, submissionId, transaction = null) {
    return ContestWinner.findOne({
      where: { contest_id: contestId, submission_id: submissionId },
      transaction
    });
  }

  async createWinner(data, transaction = null) {
    return ContestWinner.create(data, { transaction });
  }

  async updateWinner(id, data, transaction = null) {
    await ContestWinner.update(data, { where: { id }, transaction });
    return ContestWinner.findByPk(id, { transaction });
  }

  async deleteWinner(id, transaction = null) {
    const removed = await ContestWinner.destroy({ where: { id }, transaction });
    return removed > 0;
  }

  /**
   * Bài dự thi ĐỦ ĐIỀU KIỆN trao giải: tồn tại, chưa xoá mềm (model paranoid tự
   * lo), và thuộc ĐÚNG cuộc thi đang chấm. Trạng thái duyệt do service xét để
   * thông báo lỗi nói rõ lý do.
   */
  async findSubmissionForContest(contestId, submissionId, transaction = null) {
    return ContestSubmission.findOne({
      where: { id: submissionId, contest_id: contestId },
      transaction
    });
  }

  /** Lịch sử đoạt giải của một người dùng (Profile > Contest Center). */
  async findWinsByUser(userId) {
    return ContestWinner.findAll({
      where: { user_id: userId },
      include: [
        {
          model: Contest,
          as: 'contest',
          attributes: ['id', 'title', 'slug', 'status', 'publish_status', 'end_date']
        },
        { model: ContestSubmission, as: 'submission', attributes: ['id', 'title'] }
      ],
      order: [['created_at', 'DESC']]
    });
  }

  async toggleBanContest(id, banReason = null) {
    const contest = await Contest.findByPk(id);
    if (!contest) return null;
    contest.is_banned = !contest.is_banned;
    contest.ban_reason = contest.is_banned ? banReason : null;
    await contest.save();
    return contest;
  }
}

module.exports = new ContestRepository();