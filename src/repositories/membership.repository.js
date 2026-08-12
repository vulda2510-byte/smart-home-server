// src/repositories/membership.repository.js
const { Op } = require('sequelize');
const BaseRepository = require('./base.repository');
const { sequelize, User, UserProfile, MembershipPlan, UserSubscription } = require('../models');

/**
 * Toàn bộ truy vấn gói thành viên và subscription.
 * - membership_plans: nguồn sự thật duy nhất cho THÔNG TIN GÓI (tên, giá, features).
 * - user_subscriptions: nguồn sự thật duy nhất cho TRẠNG THÁI thành viên của user.
 * Không có giá / tên gói nào được hard-code ở tầng này.
 */
class MembershipRepository extends BaseRepository {
    constructor() {
        super(UserSubscription);
    }

    // ----- membership_plans -----

    /**
     * Danh sách gói dùng cho trang Membership và getPlanLadder.
     *
     * Kèm theo quyền lợi ĐANG HIỂN THỊ (Sprint 10 Part 3) để thẻ gói lấy gạch
     * đầu dòng từ bảng benefits thay vì cột JSON `features` cũ - xem
     * presentPlan(). Thứ tự theo giá tăng dần được GIỮ NGUYÊN vì thứ bậc quyền
     * lợi toàn site dựa vào đúng thứ tự này.
     */
    async findAllPlans() {
        const { MembershipPlanBenefit } = require('../models');
        return MembershipPlan.findAll({
            order: [['price', 'ASC']],
            include: [{
                model: MembershipPlanBenefit,
                as: 'benefits',
                required: false,
                where: { is_visible: true },
                separate: true,
                order: [['display_order', 'ASC'], ['created_at', 'ASC']]
            }]
        });
    }

    async findPlanById(planId) {
        const id = Number.parseInt(planId, 10);
        if (!Number.isInteger(id) || id <= 0) return null;
        return MembershipPlan.findByPk(id);
    }

    // Chỉ dùng để phân giải tham số cũ dạng ?plan=premium sang bản ghi thật trong DB.
    // Tên gói vẫn được lấy từ DB chứ không so khớp với danh sách cứng trong code.
    async findPlanByName(name) {
        if (!name) return null;
        return MembershipPlan.findOne({ where: { name: { [Op.like]: String(name).trim() } } });
    }

    // Gói mặc định khi user không có subscription nào còn hiệu lực (gói rẻ nhất, giá 0).
    async findDefaultPlan() {
        return MembershipPlan.findOne({
            where: { price: 0 },
            order: [['price', 'ASC'], ['id', 'ASC']]
        });
    }

    // ----- user_subscriptions -----

    async findActiveSubscription(userId, transaction = null) {
        return UserSubscription.findOne({
            where: {
                user_id: userId,
                status: UserSubscription.STATUS.ACTIVE,
                [Op.or]: [
                    { end_date: null },
                    { end_date: { [Op.gt]: new Date() } }
                ]
            },
            include: [{ model: MembershipPlan, as: 'plan', required: false }],
            order: [['start_date', 'DESC'], ['created_at', 'DESC']],
            transaction
        });
    }

    async findBySessionId(sessionId, transaction = null) {
        if (!sessionId) return null;
        return UserSubscription.findOne({
            where: { stripe_session_id: sessionId },
            include: [{ model: MembershipPlan, as: 'plan', required: false }],
            transaction
        });
    }

    async findHistory(userId, limit = 20) {
        return UserSubscription.findAll({
            where: { user_id: userId },
            include: [{ model: MembershipPlan, as: 'plan', required: false }],
            order: [['created_at', 'DESC']],
            limit
        });
    }

    /**
     * Đánh dấu hết hạn các subscription đã qua end_date.
     * Chạy lazy mỗi lần đọc trạng thái thành viên nên user hết hạn sẽ tự động
     * rơi về gói mặc định ngay ở request kế tiếp.
     */
    async expireOverdue(userId, transaction = null) {
        const [affected] = await UserSubscription.update(
            { status: UserSubscription.STATUS.EXPIRED },
            {
                where: {
                    user_id: userId,
                    status: UserSubscription.STATUS.ACTIVE,
                    end_date: { [Op.ne]: null, [Op.lte]: new Date() }
                },
                transaction
            }
        );
        return affected;
    }

    // Khoá các subscription đang active của user trong transaction để 2 request
    // thanh toán song song không thể cùng tạo bản ghi active (chống trùng gói).
    async lockActiveSubscriptions(userId, transaction) {
        return UserSubscription.findAll({
            where: { user_id: userId, status: UserSubscription.STATUS.ACTIVE },
            transaction,
            lock: transaction.LOCK.UPDATE
        });
    }

    async cancelSubscriptions(ids, transaction = null) {
        if (!ids || ids.length === 0) return 0;
        const [affected] = await UserSubscription.update(
            { status: UserSubscription.STATUS.CANCELLED, cancelled_at: new Date() },
            { where: { id: ids }, transaction }
        );
        return affected;
    }

    async createSubscription(data, transaction = null) {
        return UserSubscription.create(data, { transaction });
    }

    // ----- users.role (chỉ là cache phân quyền, không phải nguồn sự thật) -----

    async syncUserRole(userId, role, transaction = null) {
        return User.update({ role }, { where: { id: userId }, transaction });
    }

    async saveStripeCustomerId(userId, customerId, transaction = null) {
        if (!customerId) return null;
        return User.update({ stripe_customer_id: customerId }, { where: { id: userId }, transaction });
    }

    async runInTransaction(handler) {
        return sequelize.transaction(handler);
    }

    // ==================================================================
    // KHU QUẢN TRỊ (Sprint 10 Part 1 - Membership Admin Center)
    // ==================================================================

    get adminIncludes() {
        return [
            { model: MembershipPlan, as: 'plan', required: false },
            {
                model: User,
                as: 'user',
                attributes: ['id', 'username', 'email', 'role'],
                required: false,
                include: [{
                    model: UserProfile,
                    as: 'profile',
                    attributes: ['first_name', 'last_name', 'avatar_url'],
                    required: false
                }]
            }
        ];
    }

    /**
     * Dựng mệnh đề WHERE cho bảng quản trị. Tách riêng khỏi findAllSubscriptionsForAdmin
     * để mọi phép đếm KPI dùng ĐÚNG một bộ điều kiện với bảng đang hiển thị -
     * cùng bài học với contact.repository.buildWhere.
     */
    buildAdminWhere(filters = {}) {
        const {
            search = '', status = '', planId = '',
            dateFrom = '', dateTo = ''
        } = filters;

        const where = {};
        const and = [];

        if (status) where.status = status;
        if (planId) where.plan_id = Number.parseInt(planId, 10) || 0;

        const createdRange = {};
        let hasDateFilter = false;
        if (dateFrom) { createdRange[Op.gte] = new Date(`${dateFrom}T00:00:00`); hasDateFilter = true; }
        if (dateTo) { createdRange[Op.lte] = new Date(`${dateTo}T23:59:59.999`); hasDateFilter = true; }
        if (hasDateFilter) where.created_at = createdRange;

        /**
         * Từ khoá: mã subscription, hoặc username/email/tên của người mua.
         * Phần người dùng dùng subquery IN chứ không JOIN + LIKE - JOIN sẽ nhân
         * bản dòng và làm hỏng cả count lẫn limit (xem contact.repository).
         */
        if (search) {
            const like = sequelize.escape(`%${search}%`);
            and.push({
                [Op.or]: [
                    { id: { [Op.like]: `%${search}%` } },
                    sequelize.literal(
                        '`UserSubscription`.`user_id` IN (SELECT u.id FROM users u '
                        + 'LEFT JOIN user_profiles up ON up.user_id = u.id '
                        + `WHERE u.deleted_at IS NULL AND (u.username LIKE ${like} `
                        + `OR u.email LIKE ${like} `
                        + `OR up.first_name LIKE ${like} OR up.last_name LIKE ${like}))`
                    )
                ]
            });
        }

        if (and.length) where[Op.and] = and;
        return where;
    }

    /**
     * Bộ thứ tự sắp xếp của khu quản trị. Tách thành getter để BẢNG hiển thị và
     * FILE EXPORT dùng chung đúng một định nghĩa - export "tôn trọng sorting"
     * nghĩa là cùng thứ tự với thứ admin đang nhìn, không phải một bảng sort thứ hai.
     */
    get adminOrders() {
        return {
            newest: [['created_at', 'DESC']],
            oldest: [['created_at', 'ASC']],
            updated: [['updated_at', 'DESC']],
            start_date: [['start_date', 'DESC']],
            end_date: [['end_date', 'ASC']],
            amount: [['amount_paid', 'DESC']]
        };
    }

    /**
     * Include của bảng quản trị + áp bộ lọc billing_cycle (sống trên
     * membership_plans chứ không trên bảng này). Dùng chung cho cả danh sách
     * phân trang lẫn luồng export.
     */
    adminIncludesFor(billingCycle = '') {
        return this.adminIncludes.map(inc => {
            if (inc.as === 'plan' && billingCycle) {
                return { ...inc, where: { billing_cycle: billingCycle }, required: true };
            }
            return inc;
        });
    }

    async findAllSubscriptionsForAdmin(filters = {}) {
        const { page = 1, limit = 20, sort = 'newest', billingCycle = '' } = filters;

        const parsedLimit = Math.max(1, parseInt(limit, 10) || 20);
        const parsedPage = Math.max(1, parseInt(page, 10) || 1);

        const orders = this.adminOrders;

        // billing_cycle sống trên membership_plans, không phải trên chính bảng
        // này - lọc bằng where trên include (Sequelize tự chuyển LEFT JOIN
        // thành INNER JOIN khi include có where, đúng ý "chỉ lấy dòng khớp").
        const includes = this.adminIncludesFor(billingCycle);

        return UserSubscription.findAndCountAll({
            where: this.buildAdminWhere(filters),
            include: includes,
            order: orders[sort] || orders.newest,
            limit: parsedLimit,
            offset: (parsedPage - 1) * parsedLimit,
            distinct: true
        });
    }

    async findSubscriptionByIdForAdmin(id) {
        return UserSubscription.findByPk(id, { include: this.adminIncludes });
    }

    /**
     * Số subscription ĐANG ACTIVE tính TẠI một thời điểm bất kỳ trong quá khứ,
     * suy từ CÁC MỐC THỜI GIAN THẬT (start_date/end_date/cancelled_at) thay vì
     * cột `status` sống - `status` chỉ đúng cho HIỆN TẠI (expireOverdue chạy
     * lazy, không có dấu thời gian "khi nào đổi trạng thái" đáng tin cho quá
     * khứ). Đây là nguồn duy nhất cho khung so sánh kỳ trước ở Dashboard.
     */
    activeAsOfWhere(date) {
        return {
            start_date: { [Op.lte]: date },
            [Op.and]: [
                { [Op.or]: [{ end_date: null }, { end_date: { [Op.gt]: date } }] },
                { [Op.or]: [{ cancelled_at: null }, { cancelled_at: { [Op.gt]: date } }] }
            ]
        };
    }

    async countActiveAsOf(date, { premiumOnly = false } = {}) {
        const where = this.activeAsOfWhere(date);

        if (!premiumOnly) {
            return UserSubscription.count({ where });
        }

        return UserSubscription.count({
            where,
            include: [{
                model: MembershipPlan,
                as: 'plan',
                attributes: [],
                required: true,
                where: { price: { [Op.gt]: 0 } }
            }]
        });
    }

    /** Số subscription được TẠO trong khoảng [start, end) - "New Subscribers". */
    async countCreatedBetween(start, end) {
        return UserSubscription.count({
            where: { created_at: { [Op.gte]: start, [Op.lt]: end } }
        });
    }

    /**
     * ĐỊNH NGHĨA NGHIỆP VỤ DUY NHẤT của "một lần gia hạn", ở dạng điều kiện truy
     * vấn dùng chung.
     *
     * `is_renewal` chỉ là CỜ VẬN HÀNH đã được tính sẵn (denormalized) tại thời
     * điểm tạo dòng - nó KHÔNG phải bản thân định nghĩa nghiệp vụ. Hôm nay định
     * nghĩa đó tình cờ trùng đúng một điều kiện trên cột cờ; khi luồng thanh
     * toán đổi (vd Stripe subscription thật, hoặc bảng Payment riêng), chỉ sửa
     * DUY NHẤT chỗ này - mọi nơi đếm/lọc gia hạn đều đi qua đây nên không nơi
     * nào phải sửa theo.
     */
    get renewalCriteria() {
        return { is_renewal: true };
    }

    /** Số lần GIA HẠN được tạo trong khoảng - "Renewals". */
    async countRenewalsBetween(start, end) {
        return UserSubscription.count({
            where: { ...this.renewalCriteria, created_at: { [Op.gte]: start, [Op.lt]: end } }
        });
    }

    /** Số subscription bị HUỶ trong khoảng, tính theo cancelled_at - "Cancellations". */
    async countCancelledBetween(start, end) {
        return UserSubscription.count({
            where: { cancelled_at: { [Op.gte]: start, [Op.lt]: end } }
        });
    }

    /**
     * Số subscription HẾT HẠN TỰ NHIÊN trong khoảng, tính theo end_date -
     * "Expired". Loại các dòng đã bị huỷ tay (cancelled_at) vì đó là hành động
     * của admin/người dùng, không phải hết hạn tự nhiên - gộp chung sẽ đếm một
     * việc thành hai chỉ số khác nhau.
     */
    async countExpiredBetween(start, end) {
        return UserSubscription.count({
            where: {
                end_date: { [Op.gte]: start, [Op.lt]: end },
                cancelled_at: null
            }
        });
    }

    /**
     * Tổng tiền thu được từ các subscription TẠO trong khoảng - "Revenue".
     * Mỗi dòng user_subscriptions CHỈ được tạo sau khi Stripe xác nhận
     * payment_status === 'paid' (xem activateFromSession), nên "dòng tồn tại"
     * đã đồng nghĩa "thanh toán thành công" - không cần lọc status thêm.
     */
    async sumRevenueBetween(start, end) {
        const row = await UserSubscription.findOne({
            attributes: [[sequelize.fn('SUM', sequelize.col('amount_paid')), 'total']],
            where: { created_at: { [Op.gte]: start, [Op.lt]: end } },
            raw: true
        });
        return Number(row && row.total) || 0;
    }

    /**
     * Cập nhật một subscription (dùng cho thao tác admin không đi qua luồng
     * Stripe, vd đổi trạng thái đơn lẻ). Không dùng cho upgrade/downgrade/renew -
     * ba thao tác đó luôn HUỶ dòng cũ + TẠO dòng mới, đúng khuôn duy nhất mà
     * activateFromSession đã thiết lập cho lịch sử subscription (append-only).
     */
    async updateSubscription(id, patch, transaction = null) {
        await UserSubscription.update(patch, { where: { id }, transaction });
        return this.findSubscriptionByIdForAdmin(id);
    }

    // ==================================================================
    // DỮ LIỆU THÔ CHO ANALYTICS (Sprint 10 Part 2)
    //
    // Tầng này CHỈ gom số từ database: đếm, tổng, nhóm theo ngày/tháng/gói.
    // KHÔNG có MRR/ARR/ARPU/Churn/Renewal Rate/Revenue Growth ở đây - mọi công
    // thức SaaS thuộc về MembershipAnalyticsService. Repository không được biết
    // "MRR là gì", chỉ biết "tổng giá gói của các subscription đang chạy".
    // ==================================================================

    /**
     * Các subscription ĐANG CHẠY tại một thời điểm, gom nhóm theo gói, kèm giá
     * và chu kỳ của gói.
     *
     * Một truy vấn này phục vụ HAI thứ: nguyên liệu tính MRR/ARR và biểu đồ
     * phân bố gói - không tách thành hai câu lệnh đọc cùng một sự thật.
     *
     * Dùng lại NGUYÊN VẸN activeAsOfWhere() - cùng đúng định nghĩa "đang chạy"
     * mà thẻ KPI Total Subscribers dùng, nên hai con số không bao giờ lệch nhau.
     *
     * paranoid: false ở include: gói đã bị xoá mềm vẫn phải được tính, vì người
     * dùng vẫn đang trả tiền cho nó - bỏ qua sẽ làm doanh thu tự bốc hơi.
     */
    async aggregateActiveByPlanAsOf(date) {
        return UserSubscription.findAll({
            attributes: [
                'plan_id',
                [sequelize.fn('COUNT', sequelize.col('UserSubscription.id')), 'subscribers']
            ],
            where: this.activeAsOfWhere(date),
            include: [{
                model: MembershipPlan,
                as: 'plan',
                attributes: ['id', 'name', 'price', 'billing_cycle'],
                required: false,
                paranoid: false
            }],
            group: [
                'UserSubscription.plan_id',
                'plan.id', 'plan.name', 'plan.price', 'plan.billing_cycle'
            ],
            raw: true
        });
    }

    /**
     * Số subscription ĐẾN HẠN trong khoảng, tính theo end_date - mẫu số của
     * Renewal Rate. Đếm mọi dòng đến hạn, kể cả dòng sau đó bị huỷ hay để hết
     * hạn: đó chính là "đã có cơ hội gia hạn".
     */
    async countDueForRenewalBetween(start, end) {
        return UserSubscription.count({
            where: { end_date: { [Op.gte]: start, [Op.lt]: end } }
        });
    }

    /** Định dạng gom nhóm theo ngày / theo tháng cho chuỗi thời gian của biểu đồ. */
    groupFormat(unit) {
        return unit === 'month' ? '%Y-%m' : '%Y-%m-%d';
    }

    /**
     * SUM(amount_paid) theo từng mốc thời gian trong khoảng - nguyên liệu thô
     * cho đường "Revenue" của biểu đồ. Không nội suy, không điền mốc trống:
     * việc dựng đủ khung thời gian là của tầng analytics.
     */
    async sumRevenueGroupedBy(start, end, unit = 'day') {
        return UserSubscription.findAll({
            attributes: [
                [sequelize.fn('DATE_FORMAT', sequelize.col('created_at'), this.groupFormat(unit)), 'bucket'],
                [sequelize.fn('SUM', sequelize.col('amount_paid')), 'total']
            ],
            where: { created_at: { [Op.gte]: start, [Op.lt]: end } },
            group: [sequelize.fn('DATE_FORMAT', sequelize.col('created_at'), this.groupFormat(unit))],
            order: [[sequelize.literal('bucket'), 'ASC']],
            raw: true
        });
    }

    /**
     * COUNT theo từng mốc thời gian, tính trên MỘT cột ngày tuỳ chọn - dùng
     * chung cho cả "Renewals" (created_at + renewalCriteria) lẫn "Cancellations"
     * (cancelled_at), thay vì hai hàm gần giống nhau.
     */
    async countGroupedBy({ column, start, end, unit = 'day', where = {} }) {
        const format = this.groupFormat(unit);
        return UserSubscription.findAll({
            attributes: [
                [sequelize.fn('DATE_FORMAT', sequelize.col(column), format), 'bucket'],
                [sequelize.fn('COUNT', sequelize.col('id')), 'total']
            ],
            where: { ...where, [column]: { [Op.gte]: start, [Op.lt]: end } },
            group: [sequelize.fn('DATE_FORMAT', sequelize.col(column), format)],
            order: [[sequelize.literal('bucket'), 'ASC']],
            raw: true
        });
    }

    /**
     * Gom theo TỪNG GÓI những gì xảy ra trong khoảng: số lượt mua, số lượt gia
     * hạn và doanh thu. Nguyên liệu cho khối Membership Insights.
     *
     * Vẫn chỉ là phép đếm/tổng - "gói nào doanh thu cao nhất", "gói nào tăng
     * nhanh nhất" là KẾT LUẬN, và kết luận thuộc về MembershipAnalyticsService.
     */
    async aggregateByPlanBetween(start, end) {
        return UserSubscription.findAll({
            attributes: [
                'plan_id',
                [sequelize.fn('COUNT', sequelize.col('UserSubscription.id')), 'created'],
                [sequelize.fn('SUM', sequelize.col('is_renewal')), 'renewals'],
                [sequelize.fn('SUM', sequelize.col('amount_paid')), 'revenue']
            ],
            where: { created_at: { [Op.gte]: start, [Op.lt]: end } },
            include: [{
                model: MembershipPlan,
                as: 'plan',
                attributes: ['id', 'name', 'price', 'billing_cycle'],
                required: false,
                paranoid: false
            }],
            group: [
                'UserSubscription.plan_id',
                'plan.id', 'plan.name', 'plan.price', 'plan.billing_cycle'
            ],
            raw: true
        });
    }

    /**
     * Đếm theo từng gói trên MỘT cột ngày - dùng cho cả "huỷ theo gói"
     * (cancelled_at) lẫn "đến hạn theo gói" (end_date), thay vì hai hàm sinh đôi.
     */
    async countByPlanBetween(column, start, end) {
        return UserSubscription.findAll({
            attributes: [
                'plan_id',
                [sequelize.fn('COUNT', sequelize.col('UserSubscription.id')), 'total']
            ],
            where: { [column]: { [Op.gte]: start, [Op.lt]: end } },
            group: ['UserSubscription.plan_id'],
            raw: true
        });
    }

    /**
     * Các bản ghi subscription mới nhất trong khoảng - nguồn của dòng thời gian
     * "Recent Activities".
     *
     * KHÔNG có bảng nhật ký riêng nào được tạo thêm: mỗi dòng user_subscriptions
     * đã là một sự kiện có thật (mua mới / gia hạn / đổi gói / thao tác tay), và
     * cancelled_at là sự kiện huỷ. Tầng analytics chỉ việc đọc ra và đặt tên.
     */
    async findRecentSubscriptionEvents(start, end, limit = 20) {
        return UserSubscription.findAll({
            where: {
                [Op.or]: [
                    { created_at: { [Op.gte]: start, [Op.lt]: end } },
                    { cancelled_at: { [Op.gte]: start, [Op.lt]: end } }
                ]
            },
            include: this.adminIncludes,
            order: [['created_at', 'DESC']],
            limit
        });
    }

    /**
     * Toàn bộ dòng của một nhóm người dùng, theo thứ tự thời gian tăng dần.
     *
     * Cần để biết một lần mua là NÂNG hay HẠ gói: phải so với gói ngay trước đó
     * của CHÍNH người dùng ấy. Lấy một lượt cho cả nhóm rồi so trong bộ nhớ -
     * không bắn một truy vấn cho mỗi dòng của dòng thời gian.
     */
    async findTimelineForUsers(userIds) {
        if (!userIds || userIds.length === 0) return [];
        return UserSubscription.findAll({
            where: { user_id: userIds },
            include: [{
                model: MembershipPlan, as: 'plan',
                attributes: ['id', 'name', 'price', 'billing_cycle'],
                required: false, paranoid: false
            }],
            order: [['user_id', 'ASC'], ['created_at', 'ASC']]
        });
    }

    /**
     * Đọc subscription theo TỪNG LÔ cho luồng export.
     *
     * Async generator: mỗi lần chỉ giữ `batchSize` dòng trong bộ nhớ rồi nhả ra
     * cho writer ghi thẳng xuống response - không bao giờ nạp toàn bộ tập dữ
     * liệu, kể cả khi export hàng trăm nghìn dòng.
     *
     * Dùng lại ĐÚNG buildAdminWhere + adminOrders + adminIncludesFor của bảng
     * quản trị, nên file xuất ra khớp từng dòng với những gì admin đang lọc/sắp
     * xếp trên màn hình.
     */
    async *streamSubscriptionsForExport(filters = {}, batchSize = 500) {
        const { sort = 'newest', billingCycle = '' } = filters;
        const where = this.buildAdminWhere(filters);
        const include = this.adminIncludesFor(billingCycle);
        const order = this.adminOrders[sort] || this.adminOrders.newest;

        let offset = 0;
        for (;;) {
            const rows = await UserSubscription.findAll({
                where, include, order, limit: batchSize, offset
            });
            if (rows.length === 0) return;
            yield rows;
            if (rows.length < batchSize) return;
            offset += batchSize;
        }
    }
}

module.exports = new MembershipRepository();
