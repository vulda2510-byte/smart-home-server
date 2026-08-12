// src/controllers/membershipPlan.controller.js
//
// Membership Plans Management (Sprint 10 Part 3).
// Controller mỏng: nhận request -> gọi service -> trả JSON. Không truy vấn
// model, không tính toán, không dựng câu chữ nghiệp vụ.

const membershipPlanService = require('../services/membershipPlan.service');
const membershipService = require('../services/membership.service');
const profileService = require('../services/profile.service');
const navigationService = require('../services/navigation.service');

function bodyOf(req) {
    return req.body && typeof req.body === 'object' ? req.body : {};
}

function sendError(res, error, fallback = 'Something went wrong.') {
    const status = error && error.status ? error.status : 500;
    if (status === 500) console.error('membershipPlan.controller error:', error);
    return res.status(status).json({ success: false, message: error.message || fallback });
}

/** Người thực hiện thay đổi - dùng để ghi lịch sử. */
function adminIdOf(res) {
    return res.locals.user ? res.locals.user.id : null;
}

module.exports = {
    // --- A. TRANG WEB ---

    /** GET /admin/membership-plans */
    async renderAdminPage(req, res, next) {
        try {
            const data = await profileService.getDashboardData(res.locals.user.id);
            if (!data) return res.redirect('/logout');

            res.render('admin/membership-plans', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'admin-plans',
                title: 'Membership Plans - James Thew',
                visibilityOptions: membershipPlanService.visibilityOptions,
                visibilityLabels: membershipPlanService.visibilityLabels,
                // Danh sách chu kỳ lấy từ phần vận hành - một nguồn duy nhất.
                billingCycleOptions: membershipService.billingCycleOptions
            });
        } catch (error) {
            console.error('membershipPlan.controller.renderAdminPage error:', error);
            next(error);
        }
    },

    // --- B. GÓI ---

    /** GET /api/v1/membership/plans */
    async list(req, res) {
        try {
            const result = await membershipPlanService.listPlans(req.query, req.membershipAdminAccess);
            return res.status(200).json({ success: true, ...result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** GET /api/v1/membership/plans/:id */
    async getOne(req, res) {
        try {
            const result = await membershipPlanService.getPlan(req.params.id, req.membershipAdminAccess);
            return res.status(200).json({ success: true, data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** POST /api/v1/membership/plans */
    async create(req, res) {
        try {
            const result = await membershipPlanService.createPlan(
                bodyOf(req), req.membershipAdminAccess, adminIdOf(res)
            );
            return res.status(201).json({ success: true, message: 'Plan created.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** PATCH /api/v1/membership/plans/:id */
    async update(req, res) {
        try {
            const result = await membershipPlanService.updatePlan(
                req.params.id, bodyOf(req), req.membershipAdminAccess, adminIdOf(res)
            );
            return res.status(200).json({ success: true, message: 'Plan updated.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** PATCH /api/v1/membership/plans/:id/visibility - Publish / Unpublish. */
    async setVisibility(req, res) {
        try {
            const result = await membershipPlanService.setVisibility(
                req.params.id, bodyOf(req).visibility, req.membershipAdminAccess, adminIdOf(res)
            );
            return res.status(200).json({ success: true, message: 'Visibility updated.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** POST /api/v1/membership/plans/:id/duplicate */
    async duplicate(req, res) {
        try {
            const result = await membershipPlanService.duplicatePlan(
                req.params.id, req.membershipAdminAccess, adminIdOf(res)
            );
            return res.status(201).json({ success: true, message: 'Plan duplicated.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** POST /api/v1/membership/plans/:id/archive - XOÁ MỀM, không bao giờ xoá cứng. */
    async archive(req, res) {
        try {
            const result = await membershipPlanService.archivePlan(
                req.params.id, req.membershipAdminAccess, adminIdOf(res)
            );
            return res.status(200).json({ success: true, message: 'Plan archived.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** POST /api/v1/membership/plans/:id/restore */
    async restore(req, res) {
        try {
            const result = await membershipPlanService.restorePlan(
                req.params.id, req.membershipAdminAccess, adminIdOf(res)
            );
            return res.status(200).json({ success: true, message: 'Plan restored.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /**
     * GET /api/v1/membership/plans/:id/lifecycle (Epic 1, Sprint B Phần 3.6).
     *
     * KHÁC với lịch sử gói: membership_plan_histories ghi "trường nào đổi giá
     * trị gì", còn nhật ký vòng đời ghi "gói được lưu trữ / khôi phục lúc nào,
     * bởi ai, và vì sao một lần thử bị chặn". Hai câu hỏi khác nhau.
     */
    async getLifecycleTimeline(req, res) {
        try {
            const rows = await membershipPlanService.getLifecycleTimeline(
                req.params.id, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, count: rows.length, rows });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /**
     * POST /api/v1/membership/plans/preview
     *
     * Trả về HTML của thẻ gói, render bằng CHÍNH partials/plan-card.ejs mà
     * trang Membership công khai dùng. Không lưu gì vào database.
     *
     * Vì sao render ở máy chủ thay vì dựng lại thẻ bằng JavaScript: dựng lại ở
     * trình duyệt nghĩa là có template thứ hai, và hai template sẽ lệch nhau
     * ngay lần sửa giao diện đầu tiên.
     */
    async preview(req, res) {
        try {
            const plan = await membershipPlanService.buildPreviewModel(
                bodyOf(req), req.membershipAdminAccess
            );

            res.render('partials/plan-card', {
                plan,
                cta: null,
                slug: '',
                periodOptions: [],
                variant: plan.isPopular ? 'featured' : '',
                preview: true
            }, (err, html) => {
                if (err) return sendError(res, err, 'Could not render the preview.');
                return res.status(200).json({ success: true, data: { html } });
            });
            return undefined;
        } catch (error) {
            return sendError(res, error);
        }
    },

    // --- C. QUYỀN LỢI ---

    async listBenefits(req, res) {
        try {
            const result = await membershipPlanService.listBenefits(req.params.id, req.membershipAdminAccess);
            return res.status(200).json({ success: true, data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    async createBenefit(req, res) {
        try {
            const result = await membershipPlanService.createBenefit(
                req.params.id, bodyOf(req), req.membershipAdminAccess, adminIdOf(res)
            );
            return res.status(201).json({ success: true, message: 'Benefit added.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    async updateBenefit(req, res) {
        try {
            const result = await membershipPlanService.updateBenefit(
                req.params.benefitId, bodyOf(req), req.membershipAdminAccess, adminIdOf(res)
            );
            return res.status(200).json({ success: true, message: 'Benefit updated.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    async deleteBenefit(req, res) {
        try {
            const result = await membershipPlanService.deleteBenefit(
                req.params.benefitId, req.membershipAdminAccess, adminIdOf(res)
            );
            return res.status(200).json({ success: true, message: 'Benefit removed.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    async reorderBenefits(req, res) {
        try {
            const result = await membershipPlanService.reorderBenefits(
                req.params.id, bodyOf(req).order, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, message: 'Benefits reordered.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    // --- D. MA TRẬN TÍNH NĂNG ---

    async getFeatureMatrix(req, res) {
        try {
            const result = await membershipPlanService.getFeatureMatrix(req.membershipAdminAccess);
            return res.status(200).json({ success: true, data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    async setPlanFeatures(req, res) {
        try {
            const result = await membershipPlanService.setPlanFeatures(
                req.params.id, bodyOf(req).values, req.membershipAdminAccess, adminIdOf(res)
            );
            return res.status(200).json({ success: true, message: 'Features updated.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    }
};
