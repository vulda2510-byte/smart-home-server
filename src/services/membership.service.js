// src/services/membership.service.js
'use strict';

const membershipRepository = require('../repositories/membership.repository');
// Mọi con số TIỀN của Dashboard đi qua lớp này, không bao giờ đọc thẳng
// repository - xem membershipAnalytics.service.js để biết lý do.
const membershipAnalyticsService = require('./membershipAnalytics.service');
const settingService = require('./setting.service');
const { UserSubscription } = require('../models');

// Role 'admin' là quyền hệ thống, không phải gói thành viên nên không bao giờ
// bị resolver hạ cấp về gói mặc định.
const SYSTEM_ROLES = ['admin'];

let stripeClient = null;
function getStripe() {
    if (!process.env.STRIPE_SECRET_KEY) {
        const err = new Error('Payment gateway is not configured.');
        err.status = 503;
        throw err;
    }
    if (!stripeClient) {
        stripeClient = require('stripe')(process.env.STRIPE_SECRET_KEY);
    }
    return stripeClient;
}

function httpError(message, status) {
    const err = new Error(message);
    err.status = status;
    return err;
}

class MembershipService {
    // ------------------------------------------------------------------
    // Chuẩn hoá dữ liệu gói cho View. Mọi giá trị đều đến từ membership_plans.
    // ------------------------------------------------------------------
    presentPlan(plan) {
        if (!plan) return null;
        let features = plan.features;
        if (typeof features === 'string') {
            try { features = JSON.parse(features); } catch { features = []; }
        }
        // Sprint 10 Part 3: quyền lợi khai báo trong Membership Plans là nguồn
        // CHÍNH cho danh sách gạch đầu dòng; cột JSON `features` cũ chỉ còn là
        // phương án dự phòng cho gói chưa khai báo quyền lợi nào. Một gói không
        // bao giờ hiển thị cả hai danh sách cùng lúc.
        if (Array.isArray(plan.benefits) && plan.benefits.length) {
            features = plan.benefits
                .filter(b => b.is_visible === undefined || b.is_visible)
                .sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
                .map(b => b.title);
        }

        const price = Number(plan.price);
        return {
            id: plan.id,
            key: String(plan.name).trim().toLowerCase(),
            name: plan.name,
            price,
            priceLabel: price > 0 ? `$${price.toFixed(2)}` : 'FREE',
            billingCycle: plan.billing_cycle,
            billingCycleLabel: this.billingCycleLabel(plan.billing_cycle),
            description: plan.description || '',
            features: Array.isArray(features) ? features : [],
            isPopular: !!plan.is_popular,
            isPurchasable: price > 0
        };
    }

    // 'monthly' -> 'month' để hiển thị dạng "/month", "/ 5 months".
    billingCycleLabel(billingCycle) {
        const cycle = String(billingCycle || 'monthly').trim().toLowerCase();
        const labels = {
            daily: 'day',
            weekly: 'week',
            monthly: 'month',
            quarterly: 'quarter',
            yearly: 'year',
            annual: 'year',
            annually: 'year'
        };
        return labels[cycle] || cycle;
    }

    /**
     * MỌI gói còn hiệu lực, kể cả gói đang ẩn.
     *
     * Dùng cho khu quản trị và cho việc phân giải thứ bậc quyền lợi: một người
     * đang giữ gói đã bị ẩn vẫn phải được nhận đúng quyền của gói đó, nên danh
     * sách này KHÔNG được lọc theo visibility.
     */
    async getPlans() {
        const plans = await membershipRepository.findAllPlans();
        return plans.map(p => this.presentPlan(p));
    }

    /**
     * Chỉ những gói ĐANG PHÁT HÀNH - dùng cho trang Membership công khai.
     *
     * Đây là chỗ duy nhất mà cột `visibility` (Sprint 10 Part 3) tác động tới
     * người dùng cuối: gói Hidden/Internal biến mất khỏi trang bán hàng nhưng
     * vẫn tồn tại nguyên vẹn cho những ai đang dùng nó và cho getPlanLadder.
     *
     * Gói cũ chưa có visibility (mặc định 'published') vẫn hiện như trước.
     */
    async getPublicPlans() {
        const plans = await membershipRepository.findAllPlans();
        return plans
            .filter(p => (p.visibility || 'published') === 'published')
            .map(p => this.presentPlan(p));
    }

    // Số kỳ user được phép mua một lần (nút 1x / 5x / 10x trên trang
    // Membership) - đây là quy tắc bán hàng, không phải dữ liệu gói (gói vẫn
    // lấy từ membership_plans). Đọc qua Control Center (Sprint 9 Part 3).
    async getAllowedBillingPeriods() {
        const settings = await settingService.getMembershipSettings();
        return settings.allowedBillingPeriods;
    }

    async normalizeBillingPeriods(value) {
        const settings = await settingService.getMembershipSettings();
        const periods = Number.parseInt(value, 10);
        return settings.allowedBillingPeriods.includes(periods) ? periods : 1;
    }

    // Cộng thêm N kỳ vào một mốc thời gian dựa trên billing_cycle của gói trong DB.
    addBillingPeriods(fromDate, billingCycle, periods) {
        const date = new Date(fromDate);
        const cycle = String(billingCycle || 'monthly').trim().toLowerCase();
        const count = Math.max(1, Number.parseInt(periods, 10) || 1);

        switch (cycle) {
            case 'daily':
                date.setDate(date.getDate() + count);
                break;
            case 'weekly':
                date.setDate(date.getDate() + 7 * count);
                break;
            case 'quarterly':
                date.setMonth(date.getMonth() + 3 * count);
                break;
            case 'yearly':
            case 'annual':
            case 'annually':
                date.setFullYear(date.getFullYear() + count);
                break;
            case 'monthly':
            default:
                date.setMonth(date.getMonth() + count);
                break;
        }
        return date;
    }

    /**
     * Tìm gói người dùng chọn. Chấp nhận plan_id (ưu tiên) hoặc tên gói cũ
     * (?plan=premium) nhưng LUÔN phân giải qua DB - không có bảng ánh xạ cứng.
     */
    async findSelectedPlan({ planId, planName }) {
        let plan = null;
        if (planId !== undefined && planId !== null && planId !== '') {
            plan = await membershipRepository.findPlanById(planId);
        }
        if (!plan && planName) {
            plan = await membershipRepository.findPlanByName(planName);
        }
        return plan;
    }

    async getPurchasablePlan({ planId, planName }) {
        const plan = await this.findSelectedPlan({ planId, planName });
        if (!plan) {
            throw httpError('The selected membership plan does not exist.', 404);
        }
        const presented = this.presentPlan(plan);
        if (!presented.isPurchasable) {
            throw httpError(`The ${presented.name} plan is free and does not require checkout.`, 400);
        }
        return presented;
    }

    // ------------------------------------------------------------------
    // NGUỒN SỰ THẬT DUY NHẤT cho trạng thái thành viên.
    // Trang Membership, Profile, Sidebar và authorize() đều gọi hàm này.
    //
    // 1. Hết hạn các subscription đã qua end_date  -> status = 'expired'
    // 2. Đọc subscription còn hiệu lực (kèm membership_plans)
    // 3. Không có  -> trả về gói mặc định (giá 0) lấy từ membership_plans
    // 4. Đồng bộ users.role như một CACHE phân quyền, không phải nguồn dữ liệu
    // ------------------------------------------------------------------
    async resolveMembership(userId, options = {}) {
        const { syncRole = true, currentRole = null } = options;

        await membershipRepository.expireOverdue(userId);

        const subscription = await membershipRepository.findActiveSubscription(userId);
        const defaultPlan = await membershipRepository.findDefaultPlan();

        if (subscription && subscription.plan) {
            const plan = this.presentPlan(subscription.plan);
            if (syncRole && !SYSTEM_ROLES.includes(currentRole) && currentRole !== plan.key) {
                await membershipRepository.syncUserRole(userId, plan.key);
            }
            return {
                planId: plan.id,
                planKey: plan.key,
                planName: plan.name,
                price: plan.price,
                priceLabel: plan.priceLabel,
                billingCycle: plan.billingCycle,
                billingCycleLabel: plan.billingCycleLabel,
                description: plan.description,
                features: plan.features,
                isPopular: plan.isPopular,
                status: subscription.status,
                startDate: subscription.start_date,
                endDate: subscription.end_date,
                renewalDate: subscription.end_date,
                autoRenew: false,
                billingPeriods: subscription.billing_periods,
                amountPaid: subscription.amount_paid === null ? null : Number(subscription.amount_paid),
                currency: subscription.currency,
                paymentReference: subscription.stripe_session_id,
                subscriptionId: subscription.id,
                hasSubscriptionRecord: true,
                isPaid: true
            };
        }

        // Không còn subscription hiệu lực -> hạ cấp về gói mặc định.
        if (syncRole && !SYSTEM_ROLES.includes(currentRole) && defaultPlan) {
            const defaultKey = this.presentPlan(defaultPlan).key;
            if (currentRole !== defaultKey) {
                await membershipRepository.syncUserRole(userId, defaultKey);
            }
        }

        const plan = this.presentPlan(defaultPlan);
        return {
            planId: plan ? plan.id : null,
            planKey: plan ? plan.key : 'free',
            planName: plan ? plan.name : 'Free',
            price: plan ? plan.price : 0,
            priceLabel: plan ? plan.priceLabel : 'FREE',
            billingCycle: plan ? plan.billingCycle : null,
            billingCycleLabel: plan ? plan.billingCycleLabel : null,
            description: plan ? plan.description : '',
            features: plan ? plan.features : [],
            isPopular: plan ? plan.isPopular : false,
            status: 'active',
            startDate: null,
            endDate: null,
            renewalDate: null,
            autoRenew: false,
            billingPeriods: null,
            amountPaid: null,
            currency: null,
            paymentReference: null,
            subscriptionId: null,
            hasSubscriptionRecord: false,
            isPaid: false
        };
    }

    // ------------------------------------------------------------------
    // Tạo phiên thanh toán Stripe (one-off, mode: 'payment').
    // Giá gửi lên Stripe lấy trực tiếp từ membership_plans.price.
    // ------------------------------------------------------------------
    async createCheckoutSession({ user, planId, planName, periods, baseUrl }) {
        const plan = await this.getPurchasablePlan({ planId, planName });
        const billingPeriods = await this.normalizeBillingPeriods(periods);

        // Chặn mua trùng gói đang còn hiệu lực.
        const active = await membershipRepository.findActiveSubscription(user.id);
        if (active && active.plan_id === plan.id) {
            throw httpError(`You already have an active ${plan.name} membership.`, 409);
        }

        const stripe = getStripe();
        const unitAmount = Math.round(plan.price * 100);
        const cycleLabel = plan.billingCycle ? ` (${plan.billingCycle})` : '';

        const session = await stripe.checkout.sessions.create({
            mode: 'payment',
            payment_method_types: ['card'],
            client_reference_id: String(user.id),
            customer_email: user.email || undefined,
            line_items: [{
                price_data: {
                    currency: 'usd',
                    product_data: {
                        name: `${plan.name} Membership${cycleLabel}`,
                        description: plan.features.length
                            ? plan.features.join(' • ')
                            : `${plan.name} membership access.`
                    },
                    unit_amount: unitAmount
                },
                quantity: billingPeriods
            }],
            // metadata là dữ liệu Stripe ký và trả lại nguyên vẹn -> nguồn tin cậy
            // để xác định ai đã mua gói nào, thay cho query string trên URL.
            metadata: {
                user_id: String(user.id),
                plan_id: String(plan.id),
                billing_periods: String(billingPeriods)
            },
            success_url: `${baseUrl}/membership/success?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${baseUrl}/membership/checkout?plan_id=${plan.id}&periods=${billingPeriods}&cancelled=1`
        });

        return { session, plan, billingPeriods };
    }

    // ------------------------------------------------------------------
    // Xác minh thanh toán và kích hoạt subscription.
    // Idempotent: gọi lại với cùng session_id (webhook + trang success, hoặc
    // user F5) chỉ trả về bản ghi đã tạo, không tạo thêm.
    // ------------------------------------------------------------------
    async activateFromSession(sessionId, expectedUserId = null) {
        if (!sessionId || typeof sessionId !== 'string') {
            throw httpError('Missing Stripe checkout session reference.', 400);
        }

        const existing = await membershipRepository.findBySessionId(sessionId);
        if (existing) {
            if (expectedUserId && existing.user_id !== expectedUserId) {
                throw httpError('This payment belongs to a different account.', 403);
            }
            return { subscription: existing, plan: this.presentPlan(existing.plan), created: false };
        }

        const stripe = getStripe();
        const session = await stripe.checkout.sessions.retrieve(sessionId);

        // 1. Thanh toán phải thực sự thành công.
        if (session.payment_status !== 'paid') {
            throw httpError('This payment has not been completed.', 402);
        }

        // 2. Người mua phải khớp với người đang đăng nhập / metadata của Stripe.
        const paidUserId = session.metadata?.user_id || session.client_reference_id;
        if (!paidUserId) {
            throw httpError('This payment is not linked to any account.', 400);
        }
        if (expectedUserId && String(paidUserId) !== String(expectedUserId)) {
            throw httpError('This payment belongs to a different account.', 403);
        }

        // 3. Gói được lấy từ metadata do Stripe giữ, rồi tra lại trong DB.
        const planRecord = await membershipRepository.findPlanById(session.metadata?.plan_id);
        if (!planRecord) {
            throw httpError('The purchased plan no longer exists.', 404);
        }
        const plan = this.presentPlan(planRecord);
        const billingPeriods = await this.normalizeBillingPeriods(session.metadata?.billing_periods);

        const startDate = new Date();
        const endDate = this.addBillingPeriods(startDate, plan.billingCycle, billingPeriods);

        // Gói đang có TRƯỚC giao dịch này - dùng để phân biệt "gia hạn" (mua
        // lại đúng gói cũ) với "nâng cấp" trong thông báo tự động ở cuối hàm.
        // Đọc trước transaction vì bên trong transaction gói cũ đã bị huỷ.
        const previousActive = await membershipRepository.findActiveSubscription(paidUserId);
        const existingActivePlanId = previousActive ? previousActive.plan_id : null;

        const subscription = await membershipRepository.runInTransaction(async (t) => {
            // Khoá lại để 2 lần gọi song song (webhook + success page) không cùng ghi.
            const activeRows = await membershipRepository.lockActiveSubscriptions(paidUserId, t);

            const alreadyCreated = await membershipRepository.findBySessionId(sessionId, t);
            if (alreadyCreated) return alreadyCreated;

            // Chỉ được tồn tại 1 subscription active: các gói cũ chuyển sang 'cancelled'.
            await membershipRepository.cancelSubscriptions(activeRows.map(r => r.id), t);

            const created = await membershipRepository.createSubscription({
                user_id: paidUserId,
                plan_id: plan.id,
                status: UserSubscription.STATUS.ACTIVE,
                start_date: startDate,
                end_date: endDate,
                auto_renew: false,
                billing_periods: billingPeriods,
                // Định nghĩa "gia hạn" nằm ở resolveIsRenewal() - MỘT nơi duy
                // nhất cho cả luồng Stripe lẫn thao tác admin, cũng chính là
                // giá trị dùng để chọn câu thông báo bên dưới (không tính lại).
                is_renewal: this.resolveIsRenewal(existingActivePlanId, plan.id),
                stripe_session_id: session.id,
                stripe_payment_intent_id:
                    typeof session.payment_intent === 'string'
                        ? session.payment_intent
                        : session.payment_intent?.id || null,
                amount_paid: session.amount_total !== null && session.amount_total !== undefined
                    ? session.amount_total / 100
                    : plan.price * billingPeriods,
                currency: (session.currency || 'usd').toLowerCase()
            }, t);

            // users.role chỉ là cache cho authorize().
            await membershipRepository.syncUserRole(paidUserId, plan.key, t);
            if (session.customer) {
                await membershipRepository.saveStripeCustomerId(
                    paidUserId,
                    typeof session.customer === 'string' ? session.customer : session.customer.id,
                    t
                );
            }

            return created;
        });

        /**
         * Thông báo tự động "Membership upgraded" / "Subscription renewed"
         * (Sprint 6). require ngay tại chỗ để tránh vòng lặp import (module
         * Announcement đọc quyền qua recipeService, vốn lại dùng service này).
         *
         * `renewed` = mua lại đúng gói đang có; ngược lại là nâng cấp.
         * emit() tự nuốt lỗi nên một thông báo hỏng KHÔNG làm hỏng giao dịch
         * đã thanh toán thành công.
         */
        const announcementService = require('./announcement.service');
        await announcementService.notifyMembershipChanged({
            userId: paidUserId,
            planName: plan.name,
            renewed: this.isRenewalRow(subscription),
            endDate
        });

        return { subscription, plan, created: true };
    }

    // ------------------------------------------------------------------
    // "GIA HẠN" - ĐỊNH NGHĨA NGHIỆP VỤ (một nơi duy nhất)
    //
    // Cột `is_renewal` chỉ là CỜ VẬN HÀNH: giá trị đã chốt sẵn lúc tạo dòng để
    // đọc/lọc/đếm cho nhanh. Nó KHÔNG phải định nghĩa nghiệp vụ của "gia hạn".
    // Định nghĩa nằm ở đúng hai hàm dưới đây:
    //   - resolveIsRenewal(): phía GHI  - quyết định lúc tạo dòng.
    //   - isRenewalRow():     phía ĐỌC  - đọc lại quyết định đó từ một dòng.
    // Repository có bản song song cho phía TRUY VẤN (renewalCriteria).
    // Khi luồng thanh toán đổi (Stripe subscription thật, bảng Payment riêng,
    // hay quy tắc "gia hạn" phức tạp hơn: cùng gói VÀ liền kề trong X ngày...),
    // chỉ sửa ba chỗ đó - không nơi nào đọc thẳng row.is_renewal nữa.
    // ------------------------------------------------------------------

    /** Phía GHI: mua lại ĐÚNG gói đang có = gia hạn; khác gói = đổi gói. */
    resolveIsRenewal(previousPlanId, nextPlanId) {
        if (previousPlanId === null || previousPlanId === undefined) return false;
        if (nextPlanId === null || nextPlanId === undefined) return false;
        return String(previousPlanId) === String(nextPlanId);
    }

    /** Phía ĐỌC: một dòng subscription có phải lần gia hạn hay không. */
    isRenewalRow(row) {
        return !!(row && row.is_renewal);
    }

    /**
     * Một dòng lịch sử subscription dùng CHUNG cho Profile > Subscription
     * (getHistory) VÀ Member Detail của khu quản trị (Sprint 10 Part 1) - mỗi
     * dòng user_subscriptions là MỘT lần thanh toán thành công, nên "Payment
     * History" và "Renewal History" ở trang quản trị chỉ là hai cách nhìn khác
     * nhau của ĐÚNG MỘT danh sách này (lọc theo isRenewal), không phải hai
     * truy vấn/tính toán riêng.
     */
    presentHistoryRow(row) {
        return {
            id: row.id,
            planId: row.plan_id,
            planName: row.plan ? row.plan.name : null,
            status: row.status,
            statusLabel: UserSubscription.STATUS_LABELS[row.status] || row.status,
            startDate: row.start_date,
            endDate: row.end_date,
            billingPeriods: row.billing_periods,
            isRenewal: this.isRenewalRow(row),
            amountPaid: row.amount_paid === null ? null : Number(row.amount_paid),
            currency: row.currency,
            paymentReference: row.stripe_session_id,
            createdAt: row.created_at
        };
    }

    async getHistory(userId) {
        const membershipSettings = await settingService.getMembershipSettings();
        const rows = await membershipRepository.findHistory(userId, membershipSettings.defaultPageSize);
        return rows.map(row => this.presentHistoryRow(row));
    }

    // ==================================================================
    // KHU QUẢN TRỊ (Sprint 10 Part 1 - Membership Admin Center)
    //
    // KHÔNG có AnalyticsService, KHÔNG có biểu đồ, KHÔNG có export ở phần này -
    // đúng phạm vi Part 1. MRR/ARR/Churn/Renewal Rate/Revenue Growth CHỈ được
    // ghi lại như tài liệu (xem docblock cuối file), không được tính ở đây.
    // ==================================================================

    /**
     * Dùng lại nguyên vẹn nguồn quyền chung của dự án - không dựng phép tính
     * vai trò riêng. require TRONG hàm (không phải ở đầu file) vì
     * recipe.service.js đã require ngược lại module này (dùng
     * membershipService.resolveMembership) - require ở đầu file cả hai phía sẽ
     * tạo vòng lặp import và một bên nhận về object rỗng lúc khởi động.
     */
    async resolveViewerAccess(dbUser) {
        const recipeService = require('./recipe.service');
        return recipeService.resolveViewerAccess(dbUser);
    }

    isAdmin(access) {
        return !!access && access.isAdmin === true;
    }

    assertIsAdmin(access) {
        if (!this.isAdmin(access)) {
            throw httpError('Only administrators can manage memberships.', 403);
        }
    }

    get subscriptionStatusOptions() { return Object.values(UserSubscription.STATUS); }
    get subscriptionStatusLabels() { return UserSubscription.STATUS_LABELS; }
    get timeFilterOptions() {
        return ['today', 'yesterday', 'last_7_days', 'last_30_days', 'this_month', 'last_month', 'this_year', 'custom'];
    }
    get billingCycleOptions() {
        return ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];
    }

    // ------------------------------------------------------------------
    // 1. KHUNG THỜI GIAN + SO SÁNH KỲ TRƯỚC
    //
    // Chỉ dựng KHUNG so sánh (giá trị hiện tại + giá trị kỳ trước + % đổi) theo
    // đúng yêu cầu Part 1. Các công thức SaaS thật (MRR/ARR/Churn/Renewal
    // Rate/Revenue Growth) KHÔNG được cắm vào khung này ở đây - đó là việc của
    // MembershipAnalyticsService ở Part 2.
    // ------------------------------------------------------------------

    startOfDay(date) {
        const d = new Date(date);
        d.setHours(0, 0, 0, 0);
        return d;
    }

    addDays(date, days) {
        return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
    }

    /**
     * Quy đổi một lựa chọn Time Filter thành khoảng [start, end) và khoảng kỳ
     * trước liền kề CÙNG ĐỘ DÀI - đây là "khung so sánh" duy nhất mà mọi KPI
     * card dùng chung, nên không có card nào tự tính lại period theo cách khác.
     *
     * `end` LUÔN là cận TRÊN LOẠI TRỪ (dùng với Op.lt) để một mili-giây không
     * bao giờ vừa thuộc kỳ này vừa thuộc kỳ kia.
     */
    resolvePeriod(filterKey, { from, to } = {}) {
        const now = new Date();
        const today = this.startOfDay(now);
        let key = this.timeFilterOptions.includes(filterKey) ? filterKey : 'last_30_days';
        let start;
        let end;

        switch (key) {
            case 'today':
                start = today;
                end = this.addDays(today, 1);
                break;
            case 'yesterday':
                start = this.addDays(today, -1);
                end = today;
                break;
            case 'last_7_days':
                end = this.addDays(today, 1);
                start = this.addDays(end, -7);
                break;
            case 'this_month':
                start = new Date(now.getFullYear(), now.getMonth(), 1);
                end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
                break;
            case 'last_month':
                start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                end = new Date(now.getFullYear(), now.getMonth(), 1);
                break;
            case 'this_year':
                start = new Date(now.getFullYear(), 0, 1);
                end = new Date(now.getFullYear() + 1, 0, 1);
                break;
            case 'custom': {
                if (!from || !to) {
                    throw httpError('Custom range requires both a "from" and a "to" date.', 400);
                }
                start = this.startOfDay(new Date(from));
                end = this.addDays(this.startOfDay(new Date(to)), 1);
                if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
                    throw httpError('Invalid custom date range.', 400);
                }
                if (end <= start) {
                    throw httpError('The "to" date must be on or after the "from" date.', 400);
                }
                break;
            }
            case 'last_30_days':
            default:
                key = 'last_30_days';
                end = this.addDays(today, 1);
                start = this.addDays(end, -30);
                break;
        }

        const spanMs = end.getTime() - start.getTime();
        return {
            key,
            start,
            end,
            previousStart: new Date(start.getTime() - spanMs),
            previousEnd: start
        };
    }

    /**
     * Khung so sánh dùng CHUNG cho mọi KPI card:
     *   current       - giá trị kỳ này
     *   previous      - giá trị kỳ trước cùng độ dài
     *   difference    - chênh lệch tuyệt đối (current - previous)
     *   percentChange - % thay đổi, làm tròn 1 chữ số
     *   trend         - 'up' | 'down' | 'flat'
     *
     * `difference` và `trend` là hai trường THÊM VÀO, không đổi tên/ý nghĩa của
     * `current`/`previous`/`percentChange` nên mọi client cũ vẫn chạy nguyên.
     * Chúng có mặt để phía hiển thị (và các chỉ số Part 2) không phải tự suy
     * lại dấu của phép so sánh ở mỗi nơi vẽ.
     *
     * VẪN CHỈ LÀ KHUNG: không MRR/ARR/Churn/Renewal Rate/Revenue Growth ở đây.
     */
    computeComparison(current, previous) {
        const difference = current - previous;

        let percentChange;
        if (previous > 0) {
            percentChange = (difference / previous) * 100;
        } else {
            percentChange = current > 0 ? 100 : 0;
        }
        percentChange = Math.round(percentChange * 10) / 10;

        return {
            current,
            previous,
            difference: Math.round(difference * 100) / 100,
            percentChange,
            trend: percentChange > 0 ? 'up' : (percentChange < 0 ? 'down' : 'flat')
        };
    }

    // ------------------------------------------------------------------
    // 2. DASHBOARD KPI
    // ------------------------------------------------------------------

    /**
     * 7 thẻ KPI của Dashboard, mỗi thẻ kèm giá trị kỳ trước để tính %.
     *
     * "Total Subscribers" và "Active Premium" là ảnh chụp TẠI MỘT THỜI ĐIỂM
     * (không cộng dồn theo khoảng ngày) - giá trị hiện tại luôn chụp tại
     * "bây giờ", giá trị so sánh chụp tại đúng thời điểm kỳ trước KẾT THÚC
     * (= lúc kỳ hiện tại BẮT ĐẦU). Năm thẻ còn lại CỘNG DỒN trong khoảng ngày.
     */
    async getDashboardKpis(filters, access) {
        this.assertIsAdmin(access);
        const period = this.resolvePeriod(filters.period, { from: filters.from, to: filters.to });
        const kpis = await this.computeDashboardKpis(period);

        return {
            period: {
                key: period.key,
                start: period.start,
                end: period.end,
                previousStart: period.previousStart,
                previousEnd: period.previousEnd
            },
            kpis
        };
    }

    /**
     * Phần TÍNH của 7 thẻ KPI vận hành, tách khỏi phần phân giải Time Filter.
     *
     * Nhờ vậy trang Dashboard (Part 2.1) gọi được cùng phép tính này với MỘT kỳ
     * thời gian ĐÃ phân giải sẵn - dùng chung với chỉ số SaaS và biểu đồ trong
     * đúng một request, thay vì phân giải Time Filter hai lần rồi đọc DB hai
     * lượt cho cùng một màn hình.
     *
     * getDashboardKpis() ở trên vẫn giữ nguyên hành vi và payload cũ.
     */
    async computeDashboardKpis(period) {
        const now = new Date();

        const [
            totalNow, totalPrev,
            premiumNow, premiumPrev,
            newSubs, newSubsPrev,
            renewals, renewalsPrev,
            cancellations, cancellationsPrev,
            expired, expiredPrev,
            revenueForPeriod
        ] = await Promise.all([
            membershipRepository.countActiveAsOf(now),
            membershipRepository.countActiveAsOf(period.start),
            membershipRepository.countActiveAsOf(now, { premiumOnly: true }),
            membershipRepository.countActiveAsOf(period.start, { premiumOnly: true }),
            membershipRepository.countCreatedBetween(period.start, period.end),
            membershipRepository.countCreatedBetween(period.previousStart, period.previousEnd),
            membershipRepository.countRenewalsBetween(period.start, period.end),
            membershipRepository.countRenewalsBetween(period.previousStart, period.previousEnd),
            membershipRepository.countCancelledBetween(period.start, period.end),
            membershipRepository.countCancelledBetween(period.previousStart, period.previousEnd),
            membershipRepository.countExpiredBetween(period.start, period.end),
            membershipRepository.countExpiredBetween(period.previousStart, period.previousEnd),
            // Tiền: KHÔNG gọi repository ở đây. Lớp analytics giữ toàn quyền
            // quyết định doanh thu được đọc từ nguồn nào (hôm nay là bảng
            // subscription, mai có thể là bảng Payment) - đổi nguồn không đụng
            // tới controller hay giao diện.
            membershipAnalyticsService.getRevenueForPeriod(period)
        ]);

        return {
            totalSubscribers: this.computeComparison(totalNow, totalPrev),
            activePremium: this.computeComparison(premiumNow, premiumPrev),
            newSubscribers: this.computeComparison(newSubs, newSubsPrev),
            renewals: this.computeComparison(renewals, renewalsPrev),
            cancellations: this.computeComparison(cancellations, cancellationsPrev),
            expired: this.computeComparison(expired, expiredPrev),
            revenue: this.computeComparison(revenueForPeriod.current, revenueForPeriod.previous)
        };
    }

    // ------------------------------------------------------------------
    // 3. TRÌNH BÀY (Subscription Management + Member Detail)
    // ------------------------------------------------------------------

    plain(row) {
        if (!row) return null;
        return typeof row.toJSON === 'function' ? row.toJSON() : row;
    }

    /** Một dòng trong bảng Subscription Management. */
    presentSubscriptionAdmin(row) {
        const plain = this.plain(row);
        if (!plain) return null;

        const plan = plain.plan || null;
        const user = plain.user || null;
        const profile = user && user.profile ? user.profile : null;

        return {
            id: plain.id,
            userId: plain.user_id,
            userName: profile && (profile.first_name || profile.last_name)
                ? [profile.first_name, profile.last_name].filter(Boolean).join(' ')
                : (user ? user.username : 'Unknown'),
            username: user ? user.username : null,
            email: user ? user.email : null,
            planId: plain.plan_id,
            planName: plan ? plan.name : 'Unknown plan',
            billingCycle: plan ? plan.billing_cycle : null,
            billingCycleLabel: plan ? this.billingCycleLabel(plan.billing_cycle) : null,
            amountPaid: plain.amount_paid === null ? null : Number(plain.amount_paid),
            currency: plain.currency,
            // Luôn false trong Sprint 10 Part 1: luồng thanh toán hiện tại là
            // Stripe mode 'payment' (thu một lần), không có subscription định
            // kỳ nào để tự động gia hạn - xem UserSubscription.auto_renew.
            autoRenew: !!plain.auto_renew,
            startDate: plain.start_date,
            endDate: plain.end_date,
            status: plain.status,
            statusLabel: UserSubscription.STATUS_LABELS[plain.status] || plain.status,
            isRenewal: this.isRenewalRow(plain),
            billingPeriods: plain.billing_periods,
            createdAt: plain.created_at,
            updatedAt: plain.updated_at
        };
    }

    /** Chi tiết đầy đủ cho Member Detail - CHỈ ĐỌC, không có hành động ghi nào ở view này. */
    async getSubscriptionDetailForAdmin(id, access) {
        this.assertIsAdmin(access);

        const row = await membershipRepository.findSubscriptionByIdForAdmin(id);
        if (!row) throw httpError('Subscription not found.', 404);

        const plain = this.plain(row);
        const user = plain.user || null;
        const profile = user && user.profile ? user.profile : null;

        // Lịch sử subscription của CHÍNH người dùng này - dùng lại nguyên vẹn
        // getHistory() (Profile > Subscription), không viết lại truy vấn hay
        // phép tính thứ hai. "Renewal History" và "Payment History" chỉ là hai
        // cách lọc khác nhau trên ĐÚNG một danh sách.
        const history = await this.getHistory(plain.user_id);

        return {
            subscription: this.presentSubscriptionAdmin(row),
            account: user ? {
                id: user.id,
                username: user.username,
                email: user.email,
                role: user.role,
                name: profile && (profile.first_name || profile.last_name)
                    ? [profile.first_name, profile.last_name].filter(Boolean).join(' ')
                    : user.username,
                avatarUrl: profile ? profile.avatar_url : null
            } : null,
            membership: {
                planId: plain.plan_id,
                planName: plain.plan ? plain.plan.name : 'Unknown plan',
                billingCycle: plain.plan ? plain.plan.billing_cycle : null,
                billingCycleLabel: plain.plan ? this.billingCycleLabel(plain.plan.billing_cycle) : null,
                status: plain.status,
                statusLabel: UserSubscription.STATUS_LABELS[plain.status] || plain.status,
                billingPeriods: plain.billing_periods,
                isRenewal: this.isRenewalRow(plain)
            },
            billing: {
                amountPaid: plain.amount_paid === null ? null : Number(plain.amount_paid),
                currency: plain.currency,
                stripeSessionId: plain.stripe_session_id,
                stripePaymentIntentId: plain.stripe_payment_intent_id
            },
            timeline: {
                createdAt: plain.created_at,
                startDate: plain.start_date,
                endDate: plain.end_date,
                cancelledAt: plain.cancelled_at,
                updatedAt: plain.updated_at
            },
            renewalHistory: history.filter(h => h.isRenewal),
            paymentHistory: history
        };
    }

    // ------------------------------------------------------------------
    // 4. DANH SÁCH QUẢN TRỊ (Subscription Management)
    // ------------------------------------------------------------------

    /**
     * Số dòng mặc định của khu quản trị, lấy từ Control Center
     * (membership.default_page_size). Dùng chung cho bảng Subscription
     * Management và độ dài dòng thời gian Recent Activities - không đặt thêm
     * hằng số nghiệp vụ mới ở bất kỳ đâu.
     */
    async getAdminPageSize() {
        const membershipSettings = await settingService.getMembershipSettings();
        return membershipSettings.defaultPageSize;
    }

    async findAllSubscriptionsForAdmin(filters, access) {
        this.assertIsAdmin(access);

        const membershipSettings = await settingService.getMembershipSettings();
        const result = await membershipRepository.findAllSubscriptionsForAdmin({
            ...filters,
            limit: filters.limit || membershipSettings.defaultPageSize
        });

        return {
            count: result.count,
            rows: result.rows.map(row => this.presentSubscriptionAdmin(row))
        };
    }

    // ------------------------------------------------------------------
    // 5. HÀNH ĐỘNG QUẢN TRỊ - đều đi qua ĐÚNG một khuôn giao dịch mà
    //    activateFromSession() đã thiết lập: huỷ dòng đang active + tạo dòng
    //    MỚI. Lịch sử subscription luôn CHỈ ĐƯỢC NỐI THÊM (append-only), không
    //    bao giờ sửa đè lên một dòng đã có - đúng quy tắc đang áp dụng cho toàn
    //    bộ luồng thanh toán, không viết thêm quy tắc mới.
    // ------------------------------------------------------------------

    /**
     * Đổi gói cho một subscription đang active (Upgrade / Downgrade dùng CHUNG
     * hàm này - hướng nâng hay hạ chỉ là cách UI đặt tên nút, không phải hai
     * quy tắc nghiệp vụ khác nhau).
     *
     * Đây là thao tác của ADMIN, không có giao dịch Stripe thật đứng sau -
     * amount_paid/stripe_session_id để trống để không bao giờ bị nhầm với một
     * lần thanh toán thật.
     */
    async changeSubscriptionPlan(id, newPlanId, access) {
        this.assertIsAdmin(access);

        const row = await membershipRepository.findSubscriptionByIdForAdmin(id);
        if (!row) throw httpError('Subscription not found.', 404);
        if (row.status !== UserSubscription.STATUS.ACTIVE) {
            throw httpError('Only an active subscription can change plan.', 409);
        }

        const newPlan = await membershipRepository.findPlanById(newPlanId);
        if (!newPlan) throw httpError('The selected membership plan does not exist.', 404);
        const presentedPlan = this.presentPlan(newPlan);

        // Cùng ĐÚNG định nghĩa "gia hạn" mà luồng Stripe dùng - xem resolveIsRenewal().
        const isRenewal = this.resolveIsRenewal(row.plan_id, newPlan.id);
        const startDate = new Date();
        const billingPeriods = row.billing_periods || 1;
        const endDate = this.addBillingPeriods(startDate, presentedPlan.billingCycle, billingPeriods);

        const updated = await membershipRepository.runInTransaction(async (t) => {
            await membershipRepository.cancelSubscriptions([row.id], t);
            const created = await membershipRepository.createSubscription({
                user_id: row.user_id,
                plan_id: presentedPlan.id,
                status: UserSubscription.STATUS.ACTIVE,
                start_date: startDate,
                end_date: endDate,
                auto_renew: false,
                billing_periods: billingPeriods,
                is_renewal: isRenewal,
                stripe_session_id: null,
                stripe_payment_intent_id: null,
                amount_paid: null,
                currency: row.currency || 'usd'
            }, t);
            await membershipRepository.syncUserRole(row.user_id, presentedPlan.key, t);
            return created;
        });

        const announcementService = require('./announcement.service');
        await announcementService.notifyMembershipChanged({
            userId: row.user_id,
            planName: presentedPlan.name,
            renewed: isRenewal,
            endDate
        });

        return this.getSubscriptionDetailForAdmin(updated.id, access);
    }

    /**
     * Gia hạn tay - admin xác nhận đã thu tiền ngoài luồng Stripe (vd chuyển
     * khoản) và cấp thêm đúng một chu kỳ billing_periods hiện có của subscription.
     */
    async manualRenewSubscription(id, access) {
        this.assertIsAdmin(access);

        const row = await membershipRepository.findSubscriptionByIdForAdmin(id);
        if (!row) throw httpError('Subscription not found.', 404);
        if (row.status !== UserSubscription.STATUS.ACTIVE) {
            throw httpError('Only an active subscription can be manually renewed.', 409);
        }

        const plan = this.presentPlan(row.plan);
        const startDate = new Date();
        const billingPeriods = row.billing_periods || 1;
        const endDate = this.addBillingPeriods(startDate, plan.billingCycle, billingPeriods);

        const updated = await membershipRepository.runInTransaction(async (t) => {
            await membershipRepository.cancelSubscriptions([row.id], t);
            return membershipRepository.createSubscription({
                user_id: row.user_id,
                plan_id: row.plan_id,
                status: UserSubscription.STATUS.ACTIVE,
                start_date: startDate,
                end_date: endDate,
                auto_renew: false,
                billing_periods: billingPeriods,
                // Gia hạn tay = mua lại đúng gói đang có, nên vẫn hỏi CÙNG một
                // định nghĩa chứ không tự khẳng định `true` riêng ở đây.
                is_renewal: this.resolveIsRenewal(row.plan_id, row.plan_id),
                stripe_session_id: null,
                stripe_payment_intent_id: null,
                amount_paid: null,
                currency: row.currency || 'usd'
            }, t);
        });

        const announcementService = require('./announcement.service');
        await announcementService.notifyMembershipChanged({
            userId: row.user_id,
            planName: plan.name,
            renewed: true,
            endDate
        });

        return this.getSubscriptionDetailForAdmin(updated.id, access);
    }

    /** Huỷ - dùng lại nguyên vẹn cancelSubscriptions() đã có cho luồng thanh toán. */
    async cancelSubscriptionByAdmin(id, access) {
        this.assertIsAdmin(access);

        const row = await membershipRepository.findSubscriptionByIdForAdmin(id);
        if (!row) throw httpError('Subscription not found.', 404);
        if (row.status === UserSubscription.STATUS.CANCELLED) {
            throw httpError('This subscription has already been cancelled.', 409);
        }

        await membershipRepository.cancelSubscriptions([row.id]);

        // users.role chỉ là cache - đồng bộ ngay bằng CHÍNH resolveMembership()
        // mà mọi nơi khác dùng, thay vì tự tính lại gói mặc định ở đây.
        const user = row.user || {};
        await this.resolveMembership(row.user_id, { currentRole: user.role });

        return this.getSubscriptionDetailForAdmin(row.id, access);
    }
}

module.exports = new MembershipService();
