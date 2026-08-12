// src/controllers/membership.controller.js
const membershipService = require('../services/membership.service');
const profileService = require('../services/profile.service');
const navigationService = require('../services/navigation.service');

function baseUrlOf(req) {
    return `${req.protocol}://${req.get('host')}`;
}

const bodyOf = req => req.body || {};

function sendError(res, error, fallback = 'Internal server error') {
    const status = (error && error.status) || 500;
    if (status >= 500) {
        console.error('membership.controller error:', error);
    }
    return res.status(status).json({
        success: false,
        message: (error && error.message) || fallback
    });
}

module.exports = {
    // GET /membership - bảng giá, toàn bộ dữ liệu gói lấy từ membership_plans.
    async getPlans(req, res, next) {
        try {
            // Trang bán hàng chỉ hiện gói ĐANG PHÁT HÀNH (Sprint 10 Part 3).
            // Gói Hidden/Internal vẫn tồn tại cho người đang dùng và cho việc
            // phân giải quyền lợi - chỉ không bày bán nữa.
            const plans = await membershipService.getPublicPlans();

            // Chỉ user đã đăng nhập mới có trạng thái thành viên để so sánh.
            const membership = res.locals.user
                ? await membershipService.resolveMembership(res.locals.user.id, {
                    currentRole: res.locals.user.role
                })
                : null;

            res.render('membership/membership', {
                title: 'Membership Plans - James Thew',
                plans,
                membership,
                billingPeriodOptions: await membershipService.getAllowedBillingPeriods(),
                query: req.query
            });
        } catch (error) {
            console.error('membership.controller.getPlans error:', error);
            next(error);
        }
    },

    // GET /membership/checkout - trang xác nhận trước khi sang Stripe.
    async getCheckout(req, res, next) {
        try {
            const plan = await membershipService.getPurchasablePlan({
                planId: req.query.plan_id,
                planName: req.query.plan
            });
            const billingPeriods = await membershipService.normalizeBillingPeriods(req.query.periods || req.query.mult);

            // Đang giữ gói này rồi thì không cho thanh toán tiếp.
            const membership = await membershipService.resolveMembership(res.locals.user.id, {
                currentRole: res.locals.user.role
            });
            if (membership.hasSubscriptionRecord && membership.planId === plan.id) {
                return res.redirect('/membership?error=already_subscribed');
            }

            const total = Number((plan.price * billingPeriods).toFixed(2));

            res.render('membership/checkout', {
                title: 'Checkout - James Thew',
                plan,
                billingPeriods,
                total,
                totalLabel: `$${total.toFixed(2)}`,
                cancelled: req.query.cancelled === '1',
                membership
            });
        } catch (error) {
            if (error.status && error.status < 500) {
                return res.redirect('/membership?error=invalid_plan');
            }
            console.error('membership.controller.getCheckout error:', error);
            next(error);
        }
    },

    // POST /membership/create-checkout-session
    // Fallback không cần JavaScript: submit form thường rồi redirect sang Stripe.
    async postCheckoutSession(req, res, next) {
        try {
            const { session } = await membershipService.createCheckoutSession({
                user: res.locals.user,
                planId: req.body.plan_id,
                planName: req.body.plan,
                periods: req.body.periods || req.body.mult,
                baseUrl: baseUrlOf(req)
            });
            return res.redirect(303, session.url);
        } catch (error) {
            if (error.status === 409) {
                return res.redirect('/membership?error=already_subscribed');
            }
            if (error.status && error.status < 500) {
                return res.redirect('/membership?error=invalid_plan');
            }
            console.error('membership.controller.postCheckoutSession error:', error);
            next(error);
        }
    },

    /**
     * GET /membership/success?session_id=cs_...
     * KHÔNG tin bất kỳ tham số nào ngoài session_id: gói, số tiền và chủ sở hữu
     * đều được đọc lại từ Stripe rồi đối chiếu với DB.
     */
    async getSuccess(req, res, next) {
        try {
            const { subscription, plan } = await membershipService.activateFromSession(
                req.query.session_id,
                res.locals.user.id
            );

            res.render('membership/checkout-success', {
                title: 'Membership Activated - James Thew',
                plan,
                subscription: {
                    startDate: subscription.start_date,
                    endDate: subscription.end_date,
                    amountPaid: subscription.amount_paid === null ? null : Number(subscription.amount_paid),
                    currency: (subscription.currency || 'usd').toUpperCase(),
                    billingPeriods: subscription.billing_periods,
                    paymentReference: subscription.stripe_session_id
                }
            });
        } catch (error) {
            if (error.status && error.status < 500) {
                console.warn('membership.controller.getSuccess rejected:', error.message);
                return res.redirect(`/membership?error=payment_not_verified&reason=${encodeURIComponent(error.message)}`);
            }
            console.error('membership.controller.getSuccess error:', error);
            next(error);
        }
    },

    // GET /membership/cancel - Stripe cancel_url hoặc user bấm huỷ.
    async getCancel(req, res) {
        const planId = req.query.plan_id;
        const periods = await membershipService.normalizeBillingPeriods(req.query.periods);
        if (planId) {
            return res.redirect(`/membership/checkout?plan_id=${encodeURIComponent(planId)}&periods=${periods}&cancelled=1`);
        }
        return res.redirect('/membership?error=payment_cancelled');
    },

    // ==================================================================
    // KHU QUẢN TRỊ (Sprint 10 Part 1 - Membership Admin Center)
    // ==================================================================
    // KHÔNG import Model, KHÔNG tính thống kê ở tầng này - mọi con số và mọi
    // quy tắc nghiệp vụ nằm ở membership.service. Controller chỉ dịch request
    // sang lời gọi service và dịch kết quả sang HTTP.

    // --- A. TRANG WEB (EJS) ---

    /** GET /admin/membership - Dashboard KPI. */
    async renderAdminDashboard(req, res, next) {
        try {
            const data = await profileService.getDashboardData(res.locals.user.id);
            if (!data) return res.redirect('/logout');

            res.render('admin/membership-dashboard', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'admin-membership',
                title: 'Membership Dashboard - James Thew',
                timeFilterOptions: membershipService.timeFilterOptions,
                // Quick Actions xuất file dùng lại đúng danh sách định dạng của
                // Export Engine, không liệt kê 'csv'/'xlsx' cứng trong view.
                exportFormats: require('../services/membershipExport.service').formats
            });
        } catch (error) {
            console.error('membership.controller.renderAdminDashboard error:', error);
            next(error);
        }
    },

    /** GET /admin/membership/subscriptions - bảng quản lý subscription. */
    async renderAdminSubscriptions(req, res, next) {
        try {
            const [data, plans] = await Promise.all([
                profileService.getDashboardData(res.locals.user.id),
                membershipService.getPlans()
            ]);
            if (!data) return res.redirect('/logout');

            res.render('admin/membership-subscriptions', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'admin-membership',
                title: 'Subscription Management - James Thew',
                plans,
                statusOptions: membershipService.subscriptionStatusOptions,
                statusLabels: membershipService.subscriptionStatusLabels,
                billingCycleOptions: membershipService.billingCycleOptions
            });
        } catch (error) {
            console.error('membership.controller.renderAdminSubscriptions error:', error);
            next(error);
        }
    },

    /** GET /admin/membership/subscriptions/:id - Member Detail, CHỈ ĐỌC. */
    async renderAdminMemberDetail(req, res, next) {
        try {
            const data = await profileService.getDashboardData(res.locals.user.id);
            if (!data) return res.redirect('/logout');

            res.render('admin/membership-member-detail', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'admin-membership',
                title: 'Member Detail - James Thew',
                subscriptionId: req.params.id
            });
        } catch (error) {
            console.error('membership.controller.renderAdminMemberDetail error:', error);
            next(error);
        }
    },

    // --- B. API QUẢN TRỊ (chỉ vận hành - không có API thống kê/biểu đồ) ---

    /** GET /api/v1/membership/admin/dashboard */
    async getDashboardKpis(req, res) {
        try {
            const result = await membershipService.getDashboardKpis(req.query, req.membershipAdminAccess);
            return res.status(200).json({ success: true, data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** GET /api/v1/membership/admin/subscriptions */
    async getAllSubscriptionsForAdmin(req, res) {
        try {
            const result = await membershipService.findAllSubscriptionsForAdmin(
                req.query, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, ...result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** GET /api/v1/membership/admin/subscriptions/:id */
    async getSubscriptionDetail(req, res) {
        try {
            const result = await membershipService.getSubscriptionDetailForAdmin(
                req.params.id, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** PATCH /api/v1/membership/admin/subscriptions/:id/plan - Upgrade / Downgrade dùng chung. */
    async changeSubscriptionPlan(req, res) {
        try {
            const result = await membershipService.changeSubscriptionPlan(
                req.params.id, bodyOf(req).planId, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, message: 'Plan changed.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** POST /api/v1/membership/admin/subscriptions/:id/renew - Manual Renewal. */
    async manualRenewSubscription(req, res) {
        try {
            const result = await membershipService.manualRenewSubscription(
                req.params.id, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, message: 'Subscription renewed.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** POST /api/v1/membership/admin/subscriptions/:id/cancel */
    async cancelSubscriptionByAdmin(req, res) {
        try {
            const result = await membershipService.cancelSubscriptionByAdmin(
                req.params.id, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, message: 'Subscription cancelled.', data: result });
        } catch (error) {
            return sendError(res, error);
        }
    }
};
