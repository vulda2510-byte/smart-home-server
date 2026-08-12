// src/services/membershipPlan.service.js
//
// QUẢN LÝ SẢN PHẨM GÓI (Sprint 10 Part 3).
//
// ------------------------------------------------------------------------
// Ranh giới trách nhiệm:
//   membership.service.js        -> SUBSCRIPTION: ai đang dùng gói nào, thanh
//                                   toán, gia hạn, huỷ, phân giải quyền lợi.
//   membershipAnalytics.service  -> CHỈ SỐ: MRR/ARR/Churn/biểu đồ.
//   file này                     -> BẢN THÂN GÓI: tạo/sửa/lưu trữ sản phẩm,
//                                   quyền lợi, ma trận tính năng, lịch sử.
// Không file nào lấn sân file nào.
// ------------------------------------------------------------------------
//
// NHỮNG RÀNG BUỘC PHẢI GIỮ (phát hiện khi khảo sát trước khi code):
//
// 1. GIÁ QUYẾT ĐỊNH THỨ BẬC QUYỀN LỢI. recipeService.getPlanLadder() sắp gói
//    theo `price` tăng dần và mọi module (Recipe/Tip/Contest/Announcement) hỏi
//    "gói này có rẻ hơn gói người dùng đang giữ không". Đổi giá là đổi thứ bậc
//    truy cập của toàn site -> phải cảnh báo, không cho đổi âm thầm.
//
// 2. TÊN GÓI TRỞ THÀNH users.role. presentPlan().key = name.toLowerCase() và
//    được ghi vào users.role làm cache phân quyền; app.js còn có
//    authorize('vip') viết cứng. Đổi tên gói = làm hỏng quyền của người đang
//    dùng nó -> chặn đổi tên khi gói còn người dùng.
//
// 3. GÓI GIÁ 0 LÀ GÓI MẶC ĐỊNH. findDefaultPlan() lấy gói giá 0; mất nó thì
//    người hết hạn không rơi về đâu được -> không cho lưu trữ gói mặc định.
//
// 4. LƯU TRỮ = XOÁ MỀM. Gói bị xoá mềm biến mất khỏi mọi include (LEFT JOIN
//    của Sequelize bỏ qua dòng paranoid), nên resolveMembership() sẽ coi người
//    đang trả tiền như chưa mua gì -> chỉ cho lưu trữ khi không còn ai dùng.

const membershipPlanRepository = require('../repositories/membershipPlan.repository');
const membershipService = require('./membership.service');
// Epic 1, Sprint B Phần 3.6: lưu trữ / khôi phục gói đi qua nền tảng vòng đời
// dùng chung. Thuê bao, thanh toán và đồng bộ vai trò KHÔNG đổi.
const lifecycleEngine = require('./lifecycleEngine.service');
const membershipPlanLifecycleAdapter = require('./membershipPlanLifecycle.adapter');
const { LifecycleContext } = require('./lifecycleContext');
const { MembershipPlan, MembershipFeature, LifecycleEvent } = require('../models');

function httpError(message, status) {
    const err = new Error(message);
    err.status = status;
    return err;
}

/** Các trường được ghi lịch sử khi đổi - đúng những gì admin nhìn thấy và sửa. */
const TRACKED_FIELDS = [
    'name', 'slug', 'description', 'full_description', 'badge', 'ribbon', 'icon',
    'theme_color', 'display_order', 'price', 'yearly_price', 'currency',
    'billing_cycle', 'trial_days', 'renewal_discount', 'visibility', 'is_popular',
    'allow_purchase', 'allow_renewal', 'allow_upgrade', 'allow_downgrade',
    'stripe_product_id', 'stripe_price_id'
];

const BILLING_CYCLES = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];

class MembershipPlanService {
    // ==================================================================
    // Quyền + hằng số hiển thị (dùng lại nguồn quyền chung của dự án)
    // ==================================================================

    async resolveViewerAccess(dbUser) {
        return membershipService.resolveViewerAccess(dbUser);
    }

    assertIsAdmin(access) {
        // Dùng lại NGUYÊN VẸN cổng quyền của khu Membership Admin, không dựng
        // luật riêng cho trang Plans.
        membershipService.assertIsAdmin(access);
    }

    get visibilityOptions() { return Object.values(MembershipPlan.VISIBILITY); }
    get visibilityLabels() { return MembershipPlan.VISIBILITY_LABELS; }
    get billingCycleOptions() { return BILLING_CYCLES; }
    get featureValueTypes() { return MembershipFeature.VALUE_TYPES; }

    // ==================================================================
    // Chuẩn hoá & trình bày
    // ==================================================================

    slugify(value) {
        return String(value || '').trim().toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 80);
    }

    plain(row) {
        if (!row) return null;
        return typeof row.toJSON === 'function' ? row.toJSON() : row;
    }

    presentBenefit(row) {
        const b = this.plain(row);
        return {
            id: b.id,
            planId: b.plan_id,
            title: b.title,
            description: b.description || '',
            icon: b.icon || null,
            displayOrder: b.display_order,
            isVisible: !!b.is_visible
        };
    }

    /**
     * Danh sách gạch đầu dòng hiển thị trên thẻ gói.
     *
     * Ưu tiên Benefits (nguồn mới, có thứ tự và bật/tắt được); nếu gói chưa
     * khai báo quyền lợi nào thì lùi về cột JSON `features` cũ. Nhờ vậy CHỈ CÓ
     * MỘT danh sách được hiển thị - không bao giờ hiện cả hai chồng lên nhau.
     */
    mergeBenefits(planRow, legacyFeatures) {
        const benefits = (planRow.benefits || [])
            .map(b => this.presentBenefit(b))
            .filter(b => b.isVisible)
            .sort((a, b) => a.displayOrder - b.displayOrder);

        if (benefits.length) return benefits.map(b => b.title);
        return Array.isArray(legacyFeatures) ? legacyFeatures : [];
    }

    /**
     * Gói dưới góc nhìn QUẢN TRỊ.
     *
     * Phần dùng chung với trang công khai (tên, giá, nhãn chu kỳ, features...)
     * lấy thẳng từ membershipService.presentPlan() - không định dạng lại lần
     * hai, nên thẻ xem trước và thẻ người dùng thấy luôn khớp nhau.
     */
    presentPlanAdmin(row, stats = {}) {
        const plan = this.plain(row);
        const base = membershipService.presentPlan(row);
        const subscribers = Number(stats.subscribers || 0);
        const revenue = Number(stats.revenue || 0);

        return {
            ...base,
            features: this.mergeBenefits(plan, base.features),
            legacyFeatures: base.features,
            slug: plan.slug || this.slugify(plan.name),
            shortDescription: plan.description || '',
            fullDescription: plan.full_description || '',
            badge: plan.badge || '',
            ribbon: plan.ribbon || '',
            icon: plan.icon || '',
            themeColor: plan.theme_color || '',
            displayOrder: plan.display_order,
            yearlyPrice: plan.yearly_price === null || plan.yearly_price === undefined
                ? null : Number(plan.yearly_price),
            currency: (plan.currency || 'usd').toLowerCase(),
            trialDays: plan.trial_days,
            renewalDiscount: Number(plan.renewal_discount || 0),
            visibility: plan.visibility,
            visibilityLabel: MembershipPlan.VISIBILITY_LABELS[plan.visibility] || plan.visibility,
            isFeatured: !!plan.is_popular,
            allowPurchase: !!plan.allow_purchase,
            allowRenewal: !!plan.allow_renewal,
            allowUpgrade: !!plan.allow_upgrade,
            allowDowngrade: !!plan.allow_downgrade,
            stripeProductId: plan.stripe_product_id || '',
            stripePriceId: plan.stripe_price_id || '',
            isArchived: !!plan.deleted_at,
            archivedAt: plan.deleted_at || null,
            benefits: (plan.benefits || []).map(b => this.presentBenefit(b)),
            featureValues: (plan.planFeatures || []).reduce((acc, pf) => {
                if (pf.feature) acc[pf.feature.feature_key] = pf.value;
                return acc;
            }, {}),
            subscribers,
            revenue: Math.round(revenue * 100) / 100,
            createdAt: plan.created_at,
            updatedAt: plan.updated_at
        };
    }

    // ==================================================================
    // Đọc
    // ==================================================================

    /** Gộp số liệu subscriber/doanh thu vào danh sách gói bằng đúng hai truy vấn. */
    async buildStatsMap() {
        const [subs, revenue] = await Promise.all([
            membershipPlanRepository.countActiveSubscribersByPlan(),
            membershipPlanRepository.sumRevenueByPlan()
        ]);
        const map = new Map();
        const ensure = id => {
            const key = String(id);
            if (!map.has(key)) map.set(key, { subscribers: 0, revenue: 0 });
            return map.get(key);
        };
        subs.forEach(r => { ensure(r.plan_id).subscribers = Number(r.total) || 0; });
        revenue.forEach(r => { ensure(r.plan_id).revenue = Number(r.total) || 0; });
        return map;
    }

    async listPlans(filters, access) {
        this.assertIsAdmin(access);

        const [rows, stats] = await Promise.all([
            membershipPlanRepository.findAllForAdmin(filters),
            this.buildStatsMap()
        ]);

        const plans = rows.map(r => this.presentPlanAdmin(r, stats.get(String(r.id)) || {}));

        return { plans, summary: this.buildSummary(plans) };
    }

    /**
     * Summary Cards - CHỈ ĐỌC, tính từ chính danh sách vừa dựng nên con số trên
     * thẻ và con số trong bảng không bao giờ lệch nhau.
     *
     * "Monthly Revenue" ở đây là doanh thu định kỳ quy về tháng của các gói
     * đang bán - cùng cách quy đổi mà MembershipAnalyticsService dùng cho MRR,
     * gọi lại hàm của nó chứ không tự nhân chia lần nữa.
     */
    buildSummary(plans) {
        const analytics = require('./membershipAnalytics.service');
        const live = plans.filter(p => !p.isArchived);

        const monthlyRevenue = live.reduce((sum, p) => {
            return sum + (p.price * p.subscribers * analytics.monthlyFactor(p.billingCycle));
        }, 0);

        return {
            totalPlans: live.length,
            publishedPlans: live.filter(p => p.visibility === MembershipPlan.VISIBILITY.PUBLISHED).length,
            hiddenPlans: live.filter(p => p.visibility !== MembershipPlan.VISIBILITY.PUBLISHED).length,
            archivedPlans: plans.filter(p => p.isArchived).length,
            activeSubscribers: live.reduce((sum, p) => sum + p.subscribers, 0),
            monthlyRevenue: Math.round(monthlyRevenue * 100) / 100
        };
    }

    async getPlan(id, access) {
        this.assertIsAdmin(access);

        const row = await membershipPlanRepository.findByIdForAdmin(id);
        if (!row) throw httpError('Membership plan not found.', 404);

        const stats = await this.buildStatsMap();
        const plan = this.presentPlanAdmin(row, stats.get(String(row.id)) || {});

        const [history, features] = await Promise.all([
            membershipPlanRepository.findHistory(row.id),
            this.getFeatureCatalog()
        ]);

        return {
            plan,
            features,
            history: history.map(h => this.presentHistory(h))
        };
    }

    presentHistory(row) {
        const h = this.plain(row);
        const user = h.changedByUser || null;
        return {
            id: h.id,
            field: h.field,
            oldValue: h.old_value,
            newValue: h.new_value,
            reason: h.reason || '',
            changedBy: user ? (user.username || user.email) : 'System',
            changedAt: h.created_at
        };
    }

    // ==================================================================
    // Kiểm tra hợp lệ
    // ==================================================================

    /** Chuẩn hoá dữ liệu vào -> đúng tên cột của bảng. */
    normalizeInput(body = {}) {
        const num = (v, fallback = null) => {
            if (v === undefined || v === null || v === '') return fallback;
            const n = Number(v);
            return Number.isFinite(n) ? n : fallback;
        };
        const bool = v => v === true || v === 'true' || v === 'on' || v === 1 || v === '1';

        const patch = {};
        const set = (key, value) => { if (value !== undefined) patch[key] = value; };

        if (body.name !== undefined) set('name', String(body.name).trim());
        if (body.slug !== undefined) set('slug', this.slugify(body.slug));
        if (body.shortDescription !== undefined) set('description', String(body.shortDescription).trim());
        if (body.fullDescription !== undefined) set('full_description', String(body.fullDescription).trim());
        if (body.badge !== undefined) set('badge', String(body.badge).trim() || null);
        if (body.ribbon !== undefined) set('ribbon', String(body.ribbon).trim() || null);
        if (body.icon !== undefined) set('icon', String(body.icon).trim() || null);
        if (body.themeColor !== undefined) set('theme_color', String(body.themeColor).trim() || null);
        if (body.displayOrder !== undefined) set('display_order', num(body.displayOrder, 0));
        if (body.price !== undefined) set('price', num(body.price, 0));
        if (body.yearlyPrice !== undefined) set('yearly_price', num(body.yearlyPrice, null));
        if (body.currency !== undefined) set('currency', String(body.currency).trim().toLowerCase() || 'usd');
        if (body.billingCycle !== undefined) set('billing_cycle', String(body.billingCycle).trim().toLowerCase());
        if (body.trialDays !== undefined) set('trial_days', num(body.trialDays, 0));
        if (body.renewalDiscount !== undefined) set('renewal_discount', num(body.renewalDiscount, 0));
        if (body.visibility !== undefined) set('visibility', String(body.visibility).trim().toLowerCase());
        if (body.isFeatured !== undefined) set('is_popular', bool(body.isFeatured));
        if (body.allowPurchase !== undefined) set('allow_purchase', bool(body.allowPurchase));
        if (body.allowRenewal !== undefined) set('allow_renewal', bool(body.allowRenewal));
        if (body.allowUpgrade !== undefined) set('allow_upgrade', bool(body.allowUpgrade));
        if (body.allowDowngrade !== undefined) set('allow_downgrade', bool(body.allowDowngrade));
        if (body.stripeProductId !== undefined) set('stripe_product_id', String(body.stripeProductId).trim() || null);
        if (body.stripePriceId !== undefined) set('stripe_price_id', String(body.stripePriceId).trim() || null);

        return patch;
    }

    /** Luật chung cho cả tạo mới lẫn cập nhật. */
    async validatePlan(patch, existing = null) {
        const name = patch.name !== undefined ? patch.name : (existing && existing.name);
        const slug = patch.slug !== undefined ? patch.slug : (existing && existing.slug);
        const price = patch.price !== undefined ? patch.price : (existing && Number(existing.price));
        const yearly = patch.yearly_price !== undefined
            ? patch.yearly_price : (existing && existing.yearly_price);
        const cycle = patch.billing_cycle !== undefined
            ? patch.billing_cycle : (existing && existing.billing_cycle);
        const visibility = patch.visibility !== undefined
            ? patch.visibility : (existing && existing.visibility);

        if (!name) throw httpError('Plan name is required.', 400);
        if (!slug) throw httpError('Plan slug is required.', 400);

        if (price === null || price === undefined || Number.isNaN(price)) {
            throw httpError('Price is required.', 400);
        }
        if (price < 0) throw httpError('Price cannot be negative.', 400);
        if (yearly !== null && yearly !== undefined && Number(yearly) < 0) {
            throw httpError('Yearly price cannot be negative.', 400);
        }
        if (patch.trial_days !== undefined && patch.trial_days < 0) {
            throw httpError('Trial days cannot be negative.', 400);
        }
        if (patch.renewal_discount !== undefined
            && (patch.renewal_discount < 0 || patch.renewal_discount > 100)) {
            throw httpError('Renewal discount must be between 0 and 100.', 400);
        }
        if (!BILLING_CYCLES.includes(cycle)) {
            throw httpError(`Billing cycle must be one of: ${BILLING_CYCLES.join(', ')}.`, 400);
        }
        if (!this.visibilityOptions.includes(visibility)) {
            throw httpError(`Visibility must be one of: ${this.visibilityOptions.join(', ')}.`, 400);
        }

        // Trùng slug / trùng tên - tra cả gói đã lưu trữ vì ràng buộc unique ở
        // tầng DB không phân biệt gói còn hay đã ẩn.
        const excludeId = existing ? existing.id : null;
        if (await membershipPlanRepository.findBySlug(slug, excludeId)) {
            throw httpError(`Slug "${slug}" is already used by another plan.`, 409);
        }
        if (await membershipPlanRepository.findByName(name, excludeId)) {
            throw httpError(`A plan named "${name}" already exists.`, 409);
        }

        // Đổi TÊN gói đang có người dùng: users.role được cache theo tên gói
        // (và app.js có authorize('vip')), nên đổi tên sẽ tước quyền của chính
        // những người đang trả tiền.
        if (existing && patch.name !== undefined && patch.name !== existing.name) {
            const active = await membershipPlanRepository.countActiveSubscribers(existing.id);
            if (active > 0) {
                throw httpError(
                    `Cannot rename "${existing.name}" while ${active} member(s) are on it — `
                    + 'the plan name is used as their access role. Archive it and create a new plan instead.',
                    409
                );
            }
        }
    }

    /**
     * Điều kiện để một gói được PHÁT HÀNH.
     *
     * "Publishing incomplete plans" bị chặn ở đây: gói lên sóng phải đủ thông
     * tin để dựng được một thẻ bán hàng tử tế.
     */
    assertPublishable(plan) {
        const missing = [];
        if (!plan.name) missing.push('name');
        if (!plan.slug) missing.push('slug');
        if (!plan.description) missing.push('short description');
        if (plan.price === null || plan.price === undefined) missing.push('price');
        if (!plan.billing_cycle) missing.push('billing cycle');

        if (missing.length) {
            throw httpError(`Cannot publish an incomplete plan. Missing: ${missing.join(', ')}.`, 400);
        }
    }

    // ==================================================================
    // Ghi
    // ==================================================================

    /** So sánh trước/sau và ghi lại TỪNG trường đã đổi - cùng khuôn setting_histories. */
    buildHistoryEntries(planId, before, patch, adminId, reason) {
        const entries = [];
        TRACKED_FIELDS.forEach(field => {
            if (patch[field] === undefined) return;
            const oldValue = before ? before[field] : null;
            const newValue = patch[field];
            if (String(oldValue ?? '') === String(newValue ?? '')) return;
            entries.push({
                plan_id: planId,
                field,
                old_value: oldValue === null || oldValue === undefined ? null : String(oldValue),
                new_value: newValue === null || newValue === undefined ? null : String(newValue),
                changed_by: adminId || null,
                reason: reason || null
            });
        });
        return entries;
    }

    async createPlan(body, access, adminId) {
        this.assertIsAdmin(access);

        const patch = this.normalizeInput(body);
        if (!patch.slug && patch.name) patch.slug = this.slugify(patch.name);
        if (patch.display_order === undefined) {
            patch.display_order = (await membershipPlanRepository.maxDisplayOrder()) + 10;
        }
        if (patch.visibility === undefined) patch.visibility = MembershipPlan.VISIBILITY.HIDDEN;

        await this.validatePlan(patch, null);
        if (patch.visibility === MembershipPlan.VISIBILITY.PUBLISHED) this.assertPublishable(patch);

        const created = await membershipPlanRepository.runInTransaction(async (t) => {
            const row = await membershipPlanRepository.createPlan(patch, t);
            await membershipPlanRepository.recordHistory(
                this.buildHistoryEntries(row.id, null, patch, adminId, 'Plan created'), t
            );
            return row;
        });

        return this.getPlan(created.id, access);
    }

    async updatePlan(id, body, access, adminId) {
        this.assertIsAdmin(access);

        const existing = await membershipPlanRepository.findByIdForAdmin(id);
        if (!existing) throw httpError('Membership plan not found.', 404);

        const patch = this.normalizeInput(body);
        await this.validatePlan(patch, existing);

        const merged = { ...this.plain(existing), ...patch };
        if (merged.visibility === MembershipPlan.VISIBILITY.PUBLISHED) this.assertPublishable(merged);

        await membershipPlanRepository.runInTransaction(async (t) => {
            const entries = this.buildHistoryEntries(existing.id, this.plain(existing), patch, adminId, body.reason);
            await membershipPlanRepository.updatePlan(existing.id, patch, t);
            await membershipPlanRepository.recordHistory(entries, t);
        });

        return this.getPlan(existing.id, access);
    }

    /** Publish / Unpublish - chỉ đổi visibility, đi qua đúng luồng updatePlan. */
    async setVisibility(id, visibility, access, adminId) {
        return this.updatePlan(id, { visibility, reason: `Visibility set to ${visibility}` }, access, adminId);
    }

    /**
     * Nhân bản một gói: chép phần SẢN PHẨM + quyền lợi + ma trận tính năng.
     * KHÔNG chép subscriber, doanh thu hay lịch sử - đó là dữ liệu của gói cũ.
     * Bản sao luôn ở trạng thái Hidden để không vô tình bày bán ngay.
     */
    async duplicatePlan(id, access, adminId) {
        this.assertIsAdmin(access);

        const source = await membershipPlanRepository.findByIdForAdmin(id);
        if (!source) throw httpError('Membership plan not found.', 404);

        const src = this.plain(source);
        const baseName = `${src.name} Copy`;
        let name = baseName;
        let slug = this.slugify(baseName);
        for (let i = 2; await membershipPlanRepository.findBySlug(slug); i += 1) {
            name = `${baseName} ${i}`;
            slug = this.slugify(name);
        }

        const nextOrder = (await membershipPlanRepository.maxDisplayOrder()) + 10;
        const copy = {
            name,
            slug,
            price: src.price,
            billing_cycle: src.billing_cycle,
            description: src.description,
            full_description: src.full_description,
            features: src.features,
            is_popular: false,
            badge: src.badge,
            ribbon: src.ribbon,
            icon: src.icon,
            theme_color: src.theme_color,
            display_order: nextOrder,
            yearly_price: src.yearly_price,
            currency: src.currency,
            trial_days: src.trial_days,
            renewal_discount: src.renewal_discount,
            visibility: MembershipPlan.VISIBILITY.HIDDEN,
            allow_purchase: src.allow_purchase,
            allow_renewal: src.allow_renewal,
            allow_upgrade: src.allow_upgrade,
            allow_downgrade: src.allow_downgrade,
            // Mã Stripe KHÔNG được chép: hai sản phẩm khác nhau không thể dùng
            // chung một mã giá bên Stripe.
            stripe_product_id: null,
            stripe_price_id: null
        };

        const created = await membershipPlanRepository.runInTransaction(async (t) => {
            const row = await membershipPlanRepository.createPlan(copy, t);

            for (const benefit of (source.benefits || [])) {
                const b = this.plain(benefit);
                await membershipPlanRepository.createBenefit({
                    plan_id: row.id,
                    title: b.title,
                    description: b.description,
                    icon: b.icon,
                    display_order: b.display_order,
                    is_visible: b.is_visible
                }, t);
            }

            for (const pf of (source.planFeatures || [])) {
                const f = this.plain(pf);
                await membershipPlanRepository.setPlanFeature(row.id, f.feature_id, f.value, t);
            }

            await membershipPlanRepository.recordHistory([{
                plan_id: row.id,
                field: 'plan',
                old_value: null,
                new_value: `Duplicated from "${src.name}"`,
                changed_by: adminId || null,
                reason: 'Plan duplicated'
            }], t);

            return row;
        });

        return this.getPlan(created.id, access);
    }

    /**
     * Lưu trữ (xoá mềm). Ba lớp bảo vệ, vì mất một gói đang được dùng sẽ làm
     * hỏng quyền truy cập của người đang trả tiền:
     *   - còn người dùng đang hoạt động  -> chặn
     *   - là gói mặc định (giá 0)        -> chặn
     *   - là gói trả phí cuối cùng       -> chặn
     */
    // ==================================================================
    // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.6)
    //
    //     Lưu trữ / khôi phục nay đi qua engine dùng chung. HÀNH VI KHÔNG ĐỔI:
    //     vẫn xoá mềm, vẫn đúng ba điều kiện chặn với đúng câu chữ cũ, vẫn ghi
    //     membership_plan_histories trong cùng một giao dịch. Cái được thêm là
    //     một dòng lifecycle_event và trục lifecycle_state.
    //
    //     Ba điều kiện chặn đã chuyển sang membershipPlanLifecycle.adapter -
    //     đó là nơi quy tắc nghiệp vụ được phép sống (Sprint A Quyết định 3).
    // ==================================================================

    lifecycleContext(access, extra = {}) {
        return new LifecycleContext({
            permission: membershipPlanLifecycleAdapter.permissionFor(access),
            adapter: membershipPlanLifecycleAdapter,
            strategy: membershipPlanLifecycleAdapter.strategy,
            source: LifecycleEvent.SOURCES.ADMIN,
            ...extra
        });
    }

    /**
     * Hỏi điều kiện TRẠNG THÁI của adapter trước khi gọi engine.
     *
     * Giữ nguyên hai thông báo cũ ("already archived" / "not archived") thay vì
     * để câu chung của bản đồ chuyển trạng thái che mất - xem chú thích ở
     * adapter.precondition(). Câu chữ vẫn chỉ có một nguồn là adapter.
     */
    async assertLifecyclePrecondition(id, access, targetState) {
        const permission = membershipPlanLifecycleAdapter.permissionFor(access);
        if (!permission.allowed) return; // engine sẽ trả 403 và ghi nhật ký

        const plan = await membershipPlanRepository.findByIdForAdmin(id);
        if (!plan) throw httpError('Membership plan not found.', 404);

        const decision = membershipPlanLifecycleAdapter.precondition(plan, targetState);
        if (!decision.allow) throw httpError(decision.reason, 409);
    }

    async archivePlan(id, access, adminId, options = {}) {
        await this.assertLifecyclePrecondition(
            id, access, LifecycleEvent.LIFECYCLE_STATES.ARCHIVED
        );
        const context = this.lifecycleContext(access, options);

        await lifecycleEngine.transition({
            entityType: 'membership_plan',
            entityId: String(id),
            event: LifecycleEvent.EVENTS.ARCHIVED,
            toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.ARCHIVED
        }, context);

        // Lịch sử gói là bảng CHỈ GHI THÊM và độc lập với nhật ký vòng đời -
        // hai thứ phục vụ hai câu hỏi khác nhau, nên giữ nguyên cả hai.
        await membershipPlanRepository.recordHistory([{
            plan_id: id, field: 'archived', old_value: 'false', new_value: 'true',
            changed_by: adminId || null, reason: 'Plan archived'
        }]);

        return { archived: true, id };
    }

    async restorePlan(id, access, adminId, options = {}) {
        await this.assertLifecyclePrecondition(
            id, access, LifecycleEvent.LIFECYCLE_STATES.ACTIVE
        );
        const context = this.lifecycleContext(access, options);

        await lifecycleEngine.transition({
            entityType: 'membership_plan',
            entityId: String(id),
            event: LifecycleEvent.EVENTS.RESTORED,
            toLifecycleState: LifecycleEvent.LIFECYCLE_STATES.ACTIVE
        }, context);

        await membershipPlanRepository.recordHistory([{
            plan_id: id, field: 'archived', old_value: 'true', new_value: 'false',
            changed_by: adminId || null, reason: 'Plan restored'
        }]);

        // Giữ nguyên kiểu trả về cũ: controller và giao diện đang dùng gói đầy đủ.
        return this.getPlan(id, access);
    }

    /**
     * KHÔNG có findArchivedPlans() ở đây - CỐ Ý.
     *
     * Danh sách gói đã lưu trữ đã tồn tại từ Sprint 10:
     * findAllForAdmin({ withArchived: true }). Thêm một lối thứ hai đọc cùng
     * một thứ là nhân đôi logic, và hai danh sách sẽ lệch nhau ngay lần đầu bộ
     * lọc đổi. repository.findByLifecycleState vẫn có sẵn cho Trash Center
     * (Sprint F) khi nó cần đọc theo trục vòng đời.
     */

    /** Nhật ký VÒNG ĐỜI của một gói - khác membership_plan_histories (lịch sử sửa trường). */
    async getLifecycleTimeline(id, access) {
        this.assertIsAdmin(access);
        const events = await lifecycleEngine.getTimeline('membership_plan', String(id));
        return events.map(e => ({
            event: e.event_type,
            label: LifecycleEvent.LABELS[e.event_type] || e.event_type,
            category: e.event_category,
            from: e.lifecycle_state_before,
            to: e.lifecycle_state_after,
            reason: e.reason,
            actorId: e.actor_id,
            at: e.created_at
        }));
    }

    // ==================================================================
    // Quyền lợi
    // ==================================================================

    async listBenefits(planId, access) {
        this.assertIsAdmin(access);
        const rows = await membershipPlanRepository.findBenefits(planId);
        return rows.map(r => this.presentBenefit(r));
    }

    async createBenefit(planId, body, access, adminId) {
        this.assertIsAdmin(access);

        const plan = await membershipPlanRepository.findByIdForAdmin(planId);
        if (!plan) throw httpError('Membership plan not found.', 404);

        const title = String(body.title || '').trim();
        if (!title) throw httpError('Benefit title is required.', 400);

        const order = body.displayOrder !== undefined && body.displayOrder !== ''
            ? Number(body.displayOrder)
            : (await membershipPlanRepository.maxBenefitOrder(plan.id)) + 10;

        const created = await membershipPlanRepository.runInTransaction(async (t) => {
            const row = await membershipPlanRepository.createBenefit({
                plan_id: plan.id,
                title,
                description: String(body.description || '').trim() || null,
                icon: String(body.icon || '').trim() || null,
                display_order: order,
                is_visible: body.isVisible === undefined ? true : !!body.isVisible
            }, t);
            await membershipPlanRepository.recordHistory([{
                plan_id: plan.id, field: 'benefit', old_value: null, new_value: title,
                changed_by: adminId || null, reason: 'Benefit added'
            }], t);
            return row;
        });

        return this.presentBenefit(created);
    }

    async updateBenefit(benefitId, body, access, adminId) {
        this.assertIsAdmin(access);

        const existing = await membershipPlanRepository.findBenefitById(benefitId);
        if (!existing) throw httpError('Benefit not found.', 404);

        const patch = {};
        if (body.title !== undefined) {
            const title = String(body.title).trim();
            if (!title) throw httpError('Benefit title is required.', 400);
            patch.title = title;
        }
        if (body.description !== undefined) patch.description = String(body.description).trim() || null;
        if (body.icon !== undefined) patch.icon = String(body.icon).trim() || null;
        if (body.displayOrder !== undefined) patch.display_order = Number(body.displayOrder) || 0;
        if (body.isVisible !== undefined) patch.is_visible = !!body.isVisible;

        const updated = await membershipPlanRepository.runInTransaction(async (t) => {
            const row = await membershipPlanRepository.updateBenefit(existing.id, patch, t);
            await membershipPlanRepository.recordHistory([{
                plan_id: existing.plan_id, field: 'benefit',
                old_value: existing.title, new_value: patch.title || existing.title,
                changed_by: adminId || null, reason: 'Benefit updated'
            }], t);
            return row;
        });

        return this.presentBenefit(updated);
    }

    async deleteBenefit(benefitId, access, adminId) {
        this.assertIsAdmin(access);

        const existing = await membershipPlanRepository.findBenefitById(benefitId);
        if (!existing) throw httpError('Benefit not found.', 404);

        await membershipPlanRepository.runInTransaction(async (t) => {
            await membershipPlanRepository.deleteBenefit(existing.id, t);
            await membershipPlanRepository.recordHistory([{
                plan_id: existing.plan_id, field: 'benefit',
                old_value: existing.title, new_value: null,
                changed_by: adminId || null, reason: 'Benefit removed'
            }], t);
        });

        return { deleted: true, id: benefitId };
    }

    /** Sắp xếp lại quyền lợi bằng danh sách id theo thứ tự mới. */
    async reorderBenefits(planId, orderedIds, access) {
        this.assertIsAdmin(access);
        if (!Array.isArray(orderedIds)) throw httpError('An ordered list of benefit ids is required.', 400);

        await membershipPlanRepository.runInTransaction(async (t) => {
            for (let i = 0; i < orderedIds.length; i += 1) {
                await membershipPlanRepository.updateBenefit(orderedIds[i], { display_order: (i + 1) * 10 }, t);
            }
        });

        return this.listBenefits(planId, access);
    }

    // ==================================================================
    // Preview
    // ==================================================================

    /**
     * Dựng đối tượng gói cho ô XEM TRƯỚC từ dữ liệu đang gõ dở, KHÔNG lưu DB.
     *
     * Đi qua đúng membershipService.presentPlan() như gói thật, rồi được render
     * bằng chính partials/plan-card.ejs mà trang Membership dùng - nên xem
     * trước và bản thật không thể lệch nhau (không có template thứ hai để lệch).
     */
    async buildPreviewModel(body, access) {
        this.assertIsAdmin(access);

        const patch = this.normalizeInput(body);
        let benefits = [];

        // Gói đã tồn tại: lấy quyền lợi thật đang lưu để thẻ xem trước đủ nội dung.
        if (body.id) {
            const existing = await membershipPlanRepository.findByIdForAdmin(body.id);
            if (existing) {
                benefits = (existing.benefits || [])
                    .map(b => this.plain(b))
                    .filter(b => b.is_visible);
            }
        }

        const draftRow = {
            id: body.id || 0,
            name: patch.name || 'Untitled plan',
            price: patch.price === undefined ? 0 : patch.price,
            billing_cycle: patch.billing_cycle || 'monthly',
            description: patch.description || '',
            features: [],
            is_popular: !!patch.is_popular,
            benefits
        };

        const plan = membershipService.presentPlan(draftRow);

        return {
            ...plan,
            // Các trường trang trí mà partial biết đọc nhưng presentPlan không trả về.
            badge: patch.badge || '',
            ribbon: patch.ribbon || '',
            icon: patch.icon || '',
            themeColor: patch.theme_color || '',
            trialDays: patch.trial_days || 0
        };
    }

    // ==================================================================
    // Ma trận tính năng
    // ==================================================================

    presentFeature(row) {
        const f = this.plain(row);
        return {
            id: f.id,
            group: f.group_key,
            key: f.feature_key,
            label: f.label,
            description: f.description || '',
            valueType: f.value_type,
            displayOrder: f.display_order
        };
    }

    async getFeatureCatalog() {
        const rows = await membershipPlanRepository.findAllFeatures();
        return rows.map(r => this.presentFeature(r));
    }

    /**
     * Ma trận đầy đủ: mọi gói × mọi tính năng, kể cả ô chưa được đặt giá trị
     * (trả về null) - giao diện không phải đoán ô nào thiếu.
     */
    async getFeatureMatrix(access) {
        this.assertIsAdmin(access);

        const [features, planRows, values] = await Promise.all([
            this.getFeatureCatalog(),
            membershipPlanRepository.findAllForAdmin({}),
            membershipPlanRepository.findAllPlanFeatures()
        ]);

        const valueMap = new Map(values.map(v => [`${v.plan_id}:${v.feature_id}`, v.value]));

        return {
            features,
            plans: planRows.map(p => ({
                id: p.id,
                name: p.name,
                slug: p.slug,
                visibility: p.visibility,
                values: features.reduce((acc, f) => {
                    acc[f.key] = valueMap.get(`${p.id}:${f.id}`) ?? null;
                    return acc;
                }, {})
            }))
        };
    }

    async setPlanFeatures(planId, values, access, adminId) {
        this.assertIsAdmin(access);

        const plan = await membershipPlanRepository.findByIdForAdmin(planId);
        if (!plan) throw httpError('Membership plan not found.', 404);

        const features = await membershipPlanRepository.findAllFeatures();
        const byKey = new Map(features.map(f => [f.feature_key, f]));

        await membershipPlanRepository.runInTransaction(async (t) => {
            for (const [key, raw] of Object.entries(values || {})) {
                const feature = byKey.get(key);
                if (!feature) continue;   // khoá lạ thì bỏ qua, không dựng cột ma

                let value = raw;
                if (feature.value_type === 'boolean') {
                    value = (raw === true || raw === 'true' || raw === 1 || raw === '1') ? 'true' : 'false';
                } else if (feature.value_type === 'number') {
                    const n = Number(raw);
                    if (!Number.isFinite(n)) throw httpError(`"${feature.label}" must be a number.`, 400);
                    if (n < 0) throw httpError(`"${feature.label}" cannot be negative.`, 400);
                    value = String(n);
                } else {
                    value = raw === null || raw === undefined ? null : String(raw).slice(0, 255);
                }

                await membershipPlanRepository.setPlanFeature(plan.id, feature.id, value, t);
            }

            await membershipPlanRepository.recordHistory([{
                plan_id: plan.id, field: 'features', old_value: null,
                new_value: `${Object.keys(values || {}).length} feature value(s) updated`,
                changed_by: adminId || null, reason: 'Feature matrix updated'
            }], t);
        });

        return this.getPlan(plan.id, access);
    }
}

module.exports = new MembershipPlanService();
