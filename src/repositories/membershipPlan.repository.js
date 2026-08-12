// src/repositories/membershipPlan.repository.js
//
// Truy vấn phần SẢN PHẨM của gói (Sprint 10 Part 3).
//
// Tách khỏi membership.repository.js - nơi đó lo SUBSCRIPTION (ai đang dùng gói
// nào), còn đây lo bản thân GÓI (thứ được bày bán). Hai trách nhiệm không trộn
// vào nhau, đúng kiến trúc Part 3 yêu cầu.
//
// KHÔNG có quy tắc nghiệp vụ nào ở tầng này: không quyết định gói nào được
// xoá, không dựng câu chữ - chỉ đọc/ghi.

const { Op } = require('sequelize');
const {
    sequelize,
    MembershipPlan,
    MembershipPlanBenefit,
    MembershipFeature,
    MembershipPlanFeature,
    MembershipPlanHistory,
    UserSubscription,
    User
} = require('../models');

class MembershipPlanRepository {
    // ------------------------------------------------------------------
    // GÓI
    // ------------------------------------------------------------------

    get planIncludes() {
        return [
            {
                model: MembershipPlanBenefit, as: 'benefits', required: false,
                separate: true, order: [['display_order', 'ASC'], ['created_at', 'ASC']]
            },
            {
                model: MembershipPlanFeature, as: 'planFeatures', required: false,
                include: [{ model: MembershipFeature, as: 'feature', required: false, paranoid: false }]
            }
        ];
    }

    /**
     * Danh sách gói cho khu quản trị.
     *
     * `withArchived` dùng paranoid: false để nhìn thấy cả gói đã lưu trữ - đây
     * là màn hình DUY NHẤT được phép thấy chúng; mọi nơi khác (trang Membership,
     * getPlanLadder, checkout) vẫn chỉ thấy gói còn hoạt động.
     */
    async findAllForAdmin(filters = {}) {
        const { search = '', visibility = '', billingCycle = '', withArchived = false, sort = 'order' } = filters;

        const where = {};
        if (visibility) where.visibility = visibility;
        if (billingCycle) where.billing_cycle = billingCycle;
        if (search) {
            const like = `%${search}%`;
            where[Op.or] = [
                { name: { [Op.like]: like } },
                { slug: { [Op.like]: like } },
                { description: { [Op.like]: like } }
            ];
        }

        const orders = {
            order: [['display_order', 'ASC'], ['price', 'ASC']],
            name: [['name', 'ASC']],
            price_asc: [['price', 'ASC']],
            price_desc: [['price', 'DESC']],
            updated: [['updated_at', 'DESC']]
        };

        return MembershipPlan.findAll({
            where,
            include: this.planIncludes,
            order: orders[sort] || orders.order,
            paranoid: !withArchived
        });
    }

    async findByIdForAdmin(id, { withArchived = true } = {}) {
        const planId = Number.parseInt(id, 10);
        if (!Number.isInteger(planId) || planId <= 0) return null;
        return MembershipPlan.findByPk(planId, {
            include: this.planIncludes,
            paranoid: !withArchived
        });
    }

    /** Tra slug để chặn trùng - soi cả gói đã lưu trữ vì slug là duy nhất ở tầng DB. */
    async findBySlug(slug, excludeId = null) {
        if (!slug) return null;
        const where = { slug };
        if (excludeId) where.id = { [Op.ne]: excludeId };
        return MembershipPlan.findOne({ where, paranoid: false });
    }

    async findByName(name, excludeId = null) {
        if (!name) return null;
        const where = { name };
        if (excludeId) where.id = { [Op.ne]: excludeId };
        return MembershipPlan.findOne({ where, paranoid: false });
    }

    /**
     * Đọc NHIỀU gói theo id, kể cả gói đã lưu trữ (xoá mềm).
     * Moderation Center đọc lifecycle_events trước rồi mới cần tên gói; không có
     * hàm này thì một trang 20 dòng sẽ thành 20 truy vấn.
     */
    async findByIdsIncludingDeleted(ids) {
        if (!ids || !ids.length) return [];
        return MembershipPlan.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
    }

    async createPlan(data, transaction = null) {
        return MembershipPlan.create(data, { transaction });
    }

    async updatePlan(id, patch, transaction = null) {
        await MembershipPlan.update(patch, { where: { id }, transaction });
        return this.findByIdForAdmin(id);
    }

    /** Lưu trữ = XOÁ MỀM (paranoid). Không bao giờ xoá cứng một gói. */
    async archivePlan(id, transaction = null) {
        return MembershipPlan.destroy({ where: { id }, transaction });
    }

    async restorePlan(id, transaction = null) {
        return MembershipPlan.restore({ where: { id }, transaction });
    }

    // ------------------------------------------------------------------
    // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.6)
    //
    //     CHỈ LƯU TRỮ. archivePlan/restorePlan ở trên đã là hai thao tác ghi
    //     cần thiết; ở đây chỉ bổ sung phần còn thiếu. Không hàm nào quyết định
    //     KHI NÀO được lưu trữ - đó là việc của membershipPlanLifecycle.adapter.
    //
    //     KHÔNG có hardDelete(): gói không bao giờ bị xoá vĩnh viễn. Thuê bao
    //     trỏ vào bằng khoá ngoại ON DELETE RESTRICT nên chính cơ sở dữ liệu
    //     cũng từ chối. Không viết hàm đó ra là cách chắc chắn nhất để không ai
    //     lỡ gọi nó.
    // ------------------------------------------------------------------

    /**
     * Ghi trạng thái vòng đời lên MỘT bản ghi đã nạp sẵn.
     *
     * Dùng instance.update: update-theo-điều-kiện trên model paranoid tự chèn
     * điều kiện chưa-xoá nên không chạm được gói đã lưu trữ.
     */
    async saveLifecycleState(entity, patch, options = {}) {
        return entity.update(patch, { transaction: options.transaction });
    }

    /** Danh sách theo trạng thái vòng đời - phục vụ danh sách gói đã lưu trữ. */
    async findByLifecycleState(state) {
        return MembershipPlan.findAll({
            where: { lifecycle_state: state },
            paranoid: false,
            order: [['display_order', 'ASC']]
        });
    }

    async maxDisplayOrder() {
        const max = await MembershipPlan.max('display_order', { paranoid: false });
        return Number(max) || 0;
    }

    // ------------------------------------------------------------------
    // SỐ LIỆU THEO GÓI (chỉ đếm - không tính chỉ số SaaS nào ở đây)
    // ------------------------------------------------------------------

    /** Số người đang dùng từng gói, suy từ subscription đang hiệu lực. */
    async countActiveSubscribersByPlan() {
        const now = new Date();
        const rows = await UserSubscription.findAll({
            attributes: [
                'plan_id',
                [sequelize.fn('COUNT', sequelize.col('id')), 'total']
            ],
            where: {
                status: UserSubscription.STATUS.ACTIVE,
                [Op.or]: [{ end_date: null }, { end_date: { [Op.gt]: now } }]
            },
            group: ['plan_id'],
            raw: true
        });
        return rows;
    }

    /** Doanh thu trọn đời theo gói - dùng cho cột Revenue của bảng. */
    async sumRevenueByPlan() {
        return UserSubscription.findAll({
            attributes: [
                'plan_id',
                [sequelize.fn('SUM', sequelize.col('amount_paid')), 'total']
            ],
            group: ['plan_id'],
            raw: true
        });
    }

    /** Có ai đang dùng gói này không - câu hỏi quyết định được lưu trữ hay không. */
    async countActiveSubscribers(planId) {
        const now = new Date();
        return UserSubscription.count({
            where: {
                plan_id: planId,
                status: UserSubscription.STATUS.ACTIVE,
                [Op.or]: [{ end_date: null }, { end_date: { [Op.gt]: now } }]
            }
        });
    }

    async countAllSubscriptions(planId) {
        return UserSubscription.count({ where: { plan_id: planId } });
    }

    // ------------------------------------------------------------------
    // QUYỀN LỢI
    // ------------------------------------------------------------------

    async findBenefits(planId) {
        return MembershipPlanBenefit.findAll({
            where: { plan_id: planId },
            order: [['display_order', 'ASC'], ['created_at', 'ASC']]
        });
    }

    async findBenefitById(id) {
        return MembershipPlanBenefit.findByPk(id);
    }

    async createBenefit(data, transaction = null) {
        return MembershipPlanBenefit.create(data, { transaction });
    }

    /**
     * Cập nhật rồi trả về CHÍNH bản ghi vừa đổi.
     *
     * Phải đọc/ghi trong cùng transaction: nếu update trong transaction rồi đọc
     * lại bằng một truy vấn khác (ngoài transaction), lần đọc đó rơi vào trạng
     * thái TRƯỚC commit và trả về giá trị cũ - người dùng bấm Đổi tên xong lại
     * thấy tên cũ dù dữ liệu đã lưu đúng.
     */
    async updateBenefit(id, patch, transaction = null) {
        const row = await MembershipPlanBenefit.findByPk(id, { transaction });
        if (!row) return null;
        await row.update(patch, { transaction });
        return row;
    }

    async deleteBenefit(id, transaction = null) {
        return MembershipPlanBenefit.destroy({ where: { id }, transaction });
    }

    async maxBenefitOrder(planId) {
        const max = await MembershipPlanBenefit.max('display_order', { where: { plan_id: planId } });
        return Number(max) || 0;
    }

    // ------------------------------------------------------------------
    // MA TRẬN TÍNH NĂNG
    // ------------------------------------------------------------------

    async findAllFeatures() {
        return MembershipFeature.findAll({
            order: [['group_key', 'ASC'], ['display_order', 'ASC'], ['label', 'ASC']]
        });
    }

    async findFeatureById(id) {
        return MembershipFeature.findByPk(id);
    }

    async findPlanFeatures(planId) {
        return MembershipPlanFeature.findAll({
            where: { plan_id: planId },
            include: [{ model: MembershipFeature, as: 'feature', required: false, paranoid: false }]
        });
    }

    async findAllPlanFeatures() {
        return MembershipPlanFeature.findAll({ raw: true });
    }

    /**
     * Ghi giá trị một ô của ma trận. Dùng upsert theo cặp (plan, feature) để
     * bấm đi bấm lại không sinh ra nhiều dòng cho cùng một ô.
     */
    async setPlanFeature(planId, featureId, value, transaction = null) {
        const existing = await MembershipPlanFeature.findOne({
            where: { plan_id: planId, feature_id: featureId }, transaction
        });
        if (existing) {
            await existing.update({ value }, { transaction });
            return existing;
        }
        return MembershipPlanFeature.create(
            { plan_id: planId, feature_id: featureId, value }, { transaction }
        );
    }

    async clearPlanFeatures(planId, transaction = null) {
        return MembershipPlanFeature.destroy({ where: { plan_id: planId }, transaction });
    }

    // ------------------------------------------------------------------
    // LỊCH SỬ
    // ------------------------------------------------------------------

    async recordHistory(entries, transaction = null) {
        if (!entries || entries.length === 0) return [];
        return MembershipPlanHistory.bulkCreate(entries, { transaction });
    }

    async findHistory(planId, limit = 50) {
        return MembershipPlanHistory.findAll({
            where: { plan_id: planId },
            include: [{
                model: User, as: 'changedByUser',
                attributes: ['id', 'username', 'email'], required: false
            }],
            order: [['created_at', 'DESC']],
            limit
        });
    }

    async runInTransaction(handler) {
        return sequelize.transaction(handler);
    }
}

module.exports = new MembershipPlanRepository();
