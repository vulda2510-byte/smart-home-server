// src/services/membershipAnalytics.service.js
//
// TẦNG PHÂN TÍCH của Membership Admin Center (Sprint 10 Part 2).
//
// ------------------------------------------------------------------------
// NƠI DUY NHẤT tính chỉ số kinh doanh: MRR, ARR, ARPU, Churn Rate,
// Renewal Rate, Revenue Growth và toàn bộ dataset của biểu đồ.
//
// - Controller / route / view KHÔNG được tính bất kỳ con số nào.
// - Repository KHÔNG được biết công thức SaaS - nó chỉ đếm/tổng/nhóm dữ liệu thô.
// - CHỈ ĐỌC: không hàm nào ở đây ghi vào database.
// ------------------------------------------------------------------------
//
// ĐỘC LẬP VỚI NGUỒN DOANH THU
//
//   Hôm nay:  doanh thu  ->  các dòng user_subscriptions
//   Ngày mai: doanh thu  ->  bảng Payment  hoặc  bảng Daily Snapshot
//
// Mọi lần chạm vào dữ liệu thô đều đi qua ĐÚNG MỘT chỗ: getter `source` bên
// dưới. Đổi nguồn = viết một provider khác có cùng bộ hàm rồi trả về nó ở
// `source` - công thức, API, controller, route và giao diện KHÔNG đổi một dòng.
// (SnapshotService/cron KHÔNG thuộc Part 2 - ở đây chỉ chuẩn bị sẵn chỗ cắm.)

const membershipRepository = require('../repositories/membership.repository');

/** Làm tròn 2 chữ số - tiền và tỉ lệ phần trăm đều dùng chung mức này. */
function round2(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
}

/**
 * Chia an toàn cho mọi chỉ số dạng tỉ lệ.
 *
 * MẪU SỐ BẰNG 0 KHÔNG PHẢI LÀ 0% MỘT CÁCH HIỂN NHIÊN - nhưng "không có ai để
 * rời bỏ" thì tỉ lệ rời bỏ đúng là 0, và trả về 0 an toàn hơn nhiều so với
 * Infinity/NaN rò rỉ ra tận giao diện. Mọi công thức có phép chia BẮT BUỘC đi
 * qua hàm này để không nơi nào tự xử lý chia-cho-0 theo kiểu riêng.
 */
function safeRatio(numerator, denominator) {
    if (!denominator || denominator <= 0) return 0;
    return numerator / denominator;
}

class MembershipAnalyticsService {
    // ==================================================================
    // 0. NGUỒN DỮ LIỆU (điểm thay thế duy nhất)
    // ==================================================================

    /**
     * Provider dữ liệu thô hiện hành.
     *
     * Toàn bộ file này chỉ gọi `this.source.*`, không bao giờ gọi thẳng
     * repository - nên khi có bảng Payment hoặc bảng snapshot theo ngày, chỉ
     * cần trả về một object khác có đúng các hàm này.
     */
    get source() {
        return membershipRepository;
    }

    /** Tên nguồn doanh thu đang dùng - hiện ra ở payload API để dễ truy vết. */
    get revenueSource() {
        return 'user_subscriptions';
    }

    /**
     * Khung thời gian + khung so sánh dùng CHUNG với phần vận hành (Part 1).
     *
     * require TRONG hàm: membership.service.js đã require file này ở đầu file,
     * nên require ngược lại ở đầu file sẽ tạo vòng lặp import. Đây cũng là lý do
     * KHÔNG chép resolvePeriod/computeComparison sang đây - một Time Filter,
     * một khung so sánh, dùng ở cả hai nơi.
     */
    get framework() {
        return require('./membership.service');
    }

    // ==================================================================
    // 1. DOANH THU (giữ nguyên ranh giới đã dựng ở Part 1)
    // ==================================================================

    async sumRevenueBetween(start, end) {
        return this.source.sumRevenueBetween(start, end);
    }

    async getRevenueForPeriod(period) {
        const [current, previous] = await Promise.all([
            this.sumRevenueBetween(period.start, period.end),
            this.sumRevenueBetween(period.previousStart, period.previousEnd)
        ]);
        return { current, previous };
    }

    // ==================================================================
    // 2. MRR / ARR
    // ==================================================================

    /**
     * Quy đổi một chu kỳ thanh toán về HỆ SỐ THÁNG.
     *
     * Công thức yêu cầu:
     *     MRR = Σ(doanh thu gói theo tháng) + Σ(doanh thu gói theo năm ÷ 12)
     *
     * Hai trường hợp đó chính là `monthly -> 1` và `yearly -> 1/12` dưới đây.
     * Các chu kỳ còn lại được quy đổi theo cùng một nguyên tắc (đưa mọi thứ về
     * "một tháng") để một gói quý/tuần mới thêm sau này không âm thầm bị tính
     * thành 0 - không có chu kỳ nào bị bỏ quên.
     */
    monthlyFactor(billingCycle) {
        switch (String(billingCycle || '').toLowerCase()) {
            case 'monthly': return 1;
            case 'yearly':
            case 'annual': return 1 / 12;
            case 'quarterly': return 1 / 3;
            case 'weekly': return 52 / 12;
            case 'daily': return 365 / 12;
            default: return 1;
        }
    }

    /**
     * MRR tại MỘT thời điểm: cộng doanh thu-tháng-quy-đổi của mọi subscription
     * đang chạy lúc đó. Gói miễn phí có giá 0 nên tự động không đóng góp gì.
     */
    async calculateMrrAsOf(date) {
        const rows = await this.source.aggregateActiveByPlanAsOf(date);
        const mrr = rows.reduce((sum, row) => {
            const price = Number(row['plan.price']) || 0;
            const subscribers = Number(row.subscribers) || 0;
            return sum + price * subscribers * this.monthlyFactor(row['plan.billing_cycle']);
        }, 0);
        return round2(mrr);
    }

    /** ARR = MRR × 12. */
    toArr(mrr) {
        return round2(mrr * 12);
    }

    // ==================================================================
    // 3. CÁC CHỈ SỐ SaaS
    // ==================================================================

    /** ARPU = Doanh thu ÷ Số người đang dùng. */
    calculateArpu(revenue, activeSubscribers) {
        return round2(safeRatio(revenue, activeSubscribers));
    }

    /** Churn Rate = Số huỷ trong kỳ ÷ Số đang hoạt động ĐẦU KỲ × 100. */
    calculateChurnRate(cancelled, activeAtStart) {
        return round2(safeRatio(cancelled, activeAtStart) * 100);
    }

    /** Renewal Rate = Số gia hạn thành công ÷ Số đến hạn gia hạn × 100. */
    calculateRenewalRate(renewals, dueForRenewal) {
        return round2(safeRatio(renewals, dueForRenewal) * 100);
    }

    /** Revenue Growth = (Doanh thu kỳ này − kỳ trước) ÷ kỳ trước × 100. */
    calculateRevenueGrowth(currentRevenue, previousRevenue) {
        if (!previousRevenue || previousRevenue <= 0) {
            // Không có nền để so: có doanh thu = +100%, không có gì = 0%.
            return currentRevenue > 0 ? 100 : 0;
        }
        return round2(((currentRevenue - previousRevenue) / previousRevenue) * 100);
    }

    /**
     * Toàn bộ chỉ số SaaS cho một kỳ, mỗi chỉ số kèm kỳ trước để so sánh.
     *
     * Mọi thẻ đều trả về đúng khung { current, previous, difference,
     * percentChange, trend } của Part 1 - dùng lại computeComparison() chứ
     * không tự dựng khung so sánh thứ hai.
     *
     * Ba mốc thời gian được dùng:
     *   period.start        - đầu kỳ này (= cuối kỳ trước): ảnh chụp "đầu kỳ"
     *   period.previousStart- đầu kỳ trước
     *   trước nữa           - chỉ để Revenue Growth có giá trị kỳ trước của
     *                         CHÍNH NÓ (tăng trưởng của kỳ trước so với kỳ
     *                         trước nữa), vì bản thân Growth đã là một tỉ lệ.
     */
    async getSaasMetrics(period) {
        const now = new Date();
        const spanMs = period.end.getTime() - period.start.getTime();
        const beforePreviousStart = new Date(period.previousStart.getTime() - spanMs);

        const [
            revenue, previousRevenue, beforePreviousRevenue,
            mrrNow, mrrAtStart,
            activeNow, activeAtStart, activeAtPreviousStart,
            cancelled, cancelledPrev,
            renewals, renewalsPrev,
            dueForRenewal, dueForRenewalPrev
        ] = await Promise.all([
            this.sumRevenueBetween(period.start, period.end),
            this.sumRevenueBetween(period.previousStart, period.previousEnd),
            this.sumRevenueBetween(beforePreviousStart, period.previousStart),

            this.calculateMrrAsOf(now),
            this.calculateMrrAsOf(period.start),

            this.source.countActiveAsOf(now),
            this.source.countActiveAsOf(period.start),
            this.source.countActiveAsOf(period.previousStart),

            this.source.countCancelledBetween(period.start, period.end),
            this.source.countCancelledBetween(period.previousStart, period.previousEnd),

            this.source.countRenewalsBetween(period.start, period.end),
            this.source.countRenewalsBetween(period.previousStart, period.previousEnd),

            this.source.countDueForRenewalBetween(period.start, period.end),
            this.source.countDueForRenewalBetween(period.previousStart, period.previousEnd)
        ]);

        const compare = (current, previous) => this.framework.computeComparison(current, previous);

        return {
            revenueSource: this.revenueSource,
            metrics: {
                mrr: compare(mrrNow, mrrAtStart),
                arr: compare(this.toArr(mrrNow), this.toArr(mrrAtStart)),
                arpu: compare(
                    this.calculateArpu(revenue, activeNow),
                    this.calculateArpu(previousRevenue, activeAtStart)
                ),
                churnRate: compare(
                    this.calculateChurnRate(cancelled, activeAtStart),
                    this.calculateChurnRate(cancelledPrev, activeAtPreviousStart)
                ),
                renewalRate: compare(
                    this.calculateRenewalRate(renewals, dueForRenewal),
                    this.calculateRenewalRate(renewalsPrev, dueForRenewalPrev)
                ),
                revenueGrowth: compare(
                    this.calculateRevenueGrowth(revenue, previousRevenue),
                    this.calculateRevenueGrowth(previousRevenue, beforePreviousRevenue)
                )
            }
        };
    }

    // ==================================================================
    // 4. DATASET CHO BIỂU ĐỒ
    //
    // Trả về dữ liệu ở dạng { labels, datasets } trung lập - không màu sắc,
    // không cấu hình thư viện vẽ. Giao diện chỉ việc vẽ đúng những gì nhận
    // được, không tự cộng trừ thêm con số nào.
    // ==================================================================

    /**
     * Tên hiển thị của một gói: tên + chu kỳ, dùng CHUNG cho biểu đồ tròn,
     * Insights và Business Summary nên ba nơi không bao giờ gọi một gói bằng
     * hai cái tên khác nhau.
     *
     * Bỏ qua phần chu kỳ nếu tên gói đã tự nói lên điều đó (gói tên "Premium
     * Annual" thì không hiện thành "Premium Annual Yearly") - tên gói do admin
     * đặt trong Control Center nên phải chịu được mọi cách đặt tên.
     */
    planDisplayLabel(name, billingCycle) {
        const planName = name || 'Unknown plan';
        if (!billingCycle) return planName;

        const cycle = String(billingCycle).toLowerCase();
        const lowerName = planName.toLowerCase();

        // Các cách gọi khác của cùng một chu kỳ: gói tên "Premium Annual" đã
        // nói rõ nó là gói năm, thêm "Yearly" vào chỉ làm câu chữ rườm rà.
        const aliases = [cycle, cycle.replace(/ly$/, '')]; // monthly -> month, yearly -> year
        if (cycle === 'yearly') aliases.push('annual');
        if (cycle === 'monthly') aliases.push('month');

        if (aliases.some(alias => lowerName.includes(alias))) return planName;

        return `${planName} ${cycle.charAt(0).toUpperCase()}${cycle.slice(1)}`;
    }

    /** Ngày hay tháng: kỳ dài quá 62 ngày thì gom theo tháng cho khỏi vỡ trục. */
    resolveBucketUnit(period) {
        const days = (period.end.getTime() - period.start.getTime()) / 86400000;
        return days > 62 ? 'month' : 'day';
    }

    /** Danh sách mốc thời gian ĐẦY ĐỦ của kỳ - kể cả mốc không có dữ liệu. */
    buildBuckets(period, unit) {
        const buckets = [];
        const cursor = new Date(period.start);

        while (cursor < period.end) {
            if (unit === 'month') {
                const label = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
                buckets.push({ label, end: new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1) });
                cursor.setMonth(cursor.getMonth() + 1, 1);
            } else {
                const label = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`
                    + `-${String(cursor.getDate()).padStart(2, '0')}`;
                const end = new Date(cursor);
                end.setDate(end.getDate() + 1);
                buckets.push({ label, end });
                cursor.setDate(cursor.getDate() + 1);
            }
        }
        return buckets;
    }

    /** Đưa kết quả gom nhóm thưa của SQL về đúng khung mốc thời gian đầy đủ. */
    alignToBuckets(rows, buckets) {
        const map = new Map(rows.map(r => [String(r.bucket), Number(r.total) || 0]));
        return buckets.map(b => round2(map.get(b.label) || 0));
    }

    /**
     * Biểu đồ đường: Revenue vs MRR.
     *
     * Revenue cộng dồn TRONG từng mốc; MRR là ảnh chụp TẠI CUỐI mỗi mốc (MRR là
     * mức doanh thu định kỳ đang chạy, không phải thứ cộng dồn được) - hai
     * đường có ý nghĩa khác nhau nên được lấy theo hai cách khác nhau một cách
     * có chủ ý.
     */
    async getRevenueVsMrrSeries(period) {
        const unit = this.resolveBucketUnit(period);
        const buckets = this.buildBuckets(period, unit);

        const [revenueRows, mrrPoints] = await Promise.all([
            this.source.sumRevenueGroupedBy(period.start, period.end, unit),
            Promise.all(buckets.map(b => this.calculateMrrAsOf(b.end)))
        ]);

        return {
            unit,
            labels: buckets.map(b => b.label),
            datasets: [
                { key: 'revenue', label: 'Revenue', data: this.alignToBuckets(revenueRows, buckets) },
                { key: 'mrr', label: 'MRR', data: mrrPoints }
            ]
        };
    }

    /** Biểu đồ cột: Renewals vs Cancellations theo từng mốc thời gian. */
    async getRenewalsVsCancellationsSeries(period) {
        const unit = this.resolveBucketUnit(period);
        const buckets = this.buildBuckets(period, unit);

        const [renewalRows, cancelRows] = await Promise.all([
            // Dùng lại ĐÚNG định nghĩa "gia hạn" của phần vận hành.
            this.source.countGroupedBy({
                column: 'created_at', start: period.start, end: period.end, unit,
                where: this.source.renewalCriteria
            }),
            this.source.countGroupedBy({
                column: 'cancelled_at', start: period.start, end: period.end, unit
            })
        ]);

        return {
            unit,
            labels: buckets.map(b => b.label),
            datasets: [
                { key: 'renewals', label: 'Renewals', data: this.alignToBuckets(renewalRows, buckets) },
                { key: 'cancellations', label: 'Cancellations', data: this.alignToBuckets(cancelRows, buckets) }
            ]
        };
    }

    /**
     * Biểu đồ tròn: phân bố thành viên theo gói ĐANG CHẠY.
     *
     * Nhãn được dựng TỪ DỮ LIỆU (tên gói + chu kỳ), không liệt kê cứng
     * "Free / Premium Monthly / Premium Yearly / VIP" trong code - thêm gói mới
     * trong Control Center là biểu đồ tự có thêm lát, không phải sửa code.
     */
    async getPlanDistribution(asOf = new Date()) {
        const rows = await this.source.aggregateActiveByPlanAsOf(asOf);

        const slices = rows.map(row => {
            const name = row['plan.name'] || 'Unknown plan';
            const cycle = row['plan.billing_cycle'];
            const price = Number(row['plan.price']) || 0;
            return {
                planId: row.plan_id,
                label: this.planDisplayLabel(name, cycle),
                planName: name,
                billingCycle: cycle || null,
                isFree: price === 0,
                subscribers: Number(row.subscribers) || 0
            };
        }).sort((a, b) => b.subscribers - a.subscribers);

        const total = slices.reduce((sum, s) => sum + s.subscribers, 0);

        return {
            total,
            labels: slices.map(s => s.label),
            datasets: [{
                key: 'subscribers',
                label: 'Subscribers',
                data: slices.map(s => s.subscribers)
            }],
            slices: slices.map(s => ({
                ...s,
                // Tỉ lệ cũng do tầng này tính - giao diện không tự chia lại.
                share: round2(safeRatio(s.subscribers, total) * 100)
            }))
        };
    }

    /**
     * Biểu đồ miền: Subscriber Growth - người mua mới, người rời bỏ và TĂNG
     * TRƯỞNG RÒNG theo từng mốc.
     *
     * Net Growth = mới − huỷ, tính TẠI ĐÂY chứ không để giao diện tự trừ: đó là
     * một con số nghiệp vụ, không phải một mẹo hiển thị.
     */
    async getSubscriberGrowthSeries(period) {
        const unit = this.resolveBucketUnit(period);
        const buckets = this.buildBuckets(period, unit);

        const [newRows, cancelRows] = await Promise.all([
            this.source.countGroupedBy({
                column: 'created_at', start: period.start, end: period.end, unit
            }),
            this.source.countGroupedBy({
                column: 'cancelled_at', start: period.start, end: period.end, unit
            })
        ]);

        const created = this.alignToBuckets(newRows, buckets);
        const cancelled = this.alignToBuckets(cancelRows, buckets);

        return {
            unit,
            labels: buckets.map(b => b.label),
            datasets: [
                { key: 'newSubscribers', label: 'New Subscribers', data: created },
                { key: 'cancelled', label: 'Cancelled', data: cancelled },
                { key: 'netGrowth', label: 'Net Growth', data: created.map((v, i) => round2(v - cancelled[i])) }
            ]
        };
    }

    /** Cả bốn biểu đồ trong một lần gọi - dùng CHUNG một Time Filter đã phân giải. */
    async getCharts(period) {
        const [revenueVsMrr, renewalsVsCancellations, planDistribution, subscriberGrowth] = await Promise.all([
            this.getRevenueVsMrrSeries(period),
            this.getRenewalsVsCancellationsSeries(period),
            this.getPlanDistribution(),
            this.getSubscriberGrowthSeries(period)
        ]);
        return { revenueVsMrr, renewalsVsCancellations, planDistribution, subscriberGrowth };
    }

    // ==================================================================
    // 5. MEMBERSHIP INSIGHTS
    //
    // Những câu KẾT LUẬN ("gói nào doanh thu cao nhất", "gói nào rời bỏ nhiều
    // nhất"). Repository chỉ đưa số thô; việc chọn ra quán quân và diễn giải
    // thành câu chữ nằm TRỌN ở đây, không rơi xuống giao diện.
    // ==================================================================

    /** Gộp mọi số liệu theo gói của một kỳ về đúng một bảng tra cứu. */
    async buildPlanFacts(period) {
        const [
            current, previous,
            cancelledRows, previousCancelledRows,
            dueRows,
            activeAtStartRows, activeAtPreviousStartRows
        ] = await Promise.all([
            this.source.aggregateByPlanBetween(period.start, period.end),
            this.source.aggregateByPlanBetween(period.previousStart, period.previousEnd),
            this.source.countByPlanBetween('cancelled_at', period.start, period.end),
            this.source.countByPlanBetween('cancelled_at', period.previousStart, period.previousEnd),
            this.source.countByPlanBetween('end_date', period.start, period.end),
            this.source.aggregateActiveByPlanAsOf(period.start),
            this.source.aggregateActiveByPlanAsOf(period.previousStart)
        ]);

        const num = v => Number(v) || 0;
        const byPlan = new Map();
        const ensure = (planId, row = {}) => {
            const key = String(planId);
            if (!byPlan.has(key)) {
                byPlan.set(key, {
                    planId,
                    planName: row['plan.name'] || 'Unknown plan',
                    billingCycle: row['plan.billing_cycle'] || null,
                    price: num(row['plan.price']),
                    created: 0, previousCreated: 0, renewals: 0, previousRenewals: 0,
                    revenue: 0, cancelled: 0, previousCancelled: 0,
                    dueForRenewal: 0, activeAtStart: 0, activeAtPreviousStart: 0
                });
            }
            const fact = byPlan.get(key);
            if (row['plan.name'] && fact.planName === 'Unknown plan') fact.planName = row['plan.name'];
            if (row['plan.billing_cycle'] && !fact.billingCycle) fact.billingCycle = row['plan.billing_cycle'];
            return fact;
        };

        current.forEach(r => {
            const f = ensure(r.plan_id, r);
            f.created = num(r.created);
            f.renewals = num(r.renewals);
            f.revenue = round2(num(r.revenue));
        });
        previous.forEach(r => {
            const f = ensure(r.plan_id, r);
            f.previousCreated = num(r.created);
            f.previousRenewals = num(r.renewals);
        });
        cancelledRows.forEach(r => { ensure(r.plan_id).cancelled = num(r.total); });
        previousCancelledRows.forEach(r => { ensure(r.plan_id).previousCancelled = num(r.total); });
        dueRows.forEach(r => { ensure(r.plan_id).dueForRenewal = num(r.total); });
        activeAtStartRows.forEach(r => { ensure(r.plan_id, r).activeAtStart = num(r.subscribers); });
        activeAtPreviousStartRows.forEach(r => {
            ensure(r.plan_id, r).activeAtPreviousStart = num(r.subscribers);
        });

        // Tỉ lệ dùng lại ĐÚNG các hàm công thức ở trên, không tính kiểu khác.
        return [...byPlan.values()].map(f => {
            const churnRate = this.calculateChurnRate(f.cancelled, f.activeAtStart);
            const previousChurnRate = this.calculateChurnRate(f.previousCancelled, f.activeAtPreviousStart);
            return {
                ...f,
                // "Người mua MỚI" khác "số lượt mua": trừ đi các lượt gia hạn,
                // nếu không một người gia hạn ba lần sẽ bị đếm thành ba thành viên mới.
                newMembers: Math.max(0, f.created - f.renewals),
                previousNewMembers: Math.max(0, f.previousCreated - f.previousRenewals),
                renewalRate: this.calculateRenewalRate(f.renewals, f.dueForRenewal),
                churnRate,
                previousChurnRate,
                // Chênh lệch ĐIỂM PHẦN TRĂM (5% -> 8% là +3.2 điểm), không phải
                // phần trăm của phần trăm - đúng cách đọc của một câu về rủi ro.
                churnChange: round2(churnRate - previousChurnRate),
                growthRate: this.calculateRevenueGrowth(f.created, f.previousCreated)
            };
        });
    }

    /** Chọn phần tử lớn nhất theo một tiêu chí; bỏ qua khi tiêu chí đó bằng 0. */
    pickTop(facts, valueOf) {
        let best = null;
        facts.forEach(f => {
            const v = valueOf(f);
            if (v > 0 && (best === null || v > valueOf(best))) best = f;
        });
        return best;
    }

    /**
     * Membership Insights - danh sách câu tóm tắt CHỈ ĐỌC.
     *
     * Mỗi mục luôn có mặt kể cả khi chưa đủ dữ liệu (available = false), để
     * giao diện không phải đoán xem thiếu mục nào.
     */
    async getInsights(period) {
        return this.buildInsights(await this.buildPlanFacts(period));
    }

    /**
     * Phần dựng câu của Insights, tách khỏi phần đọc dữ liệu.
     *
     * Nhờ vậy Dashboard đọc bảng số liệu theo gói ĐÚNG MỘT LẦN rồi dùng lại cho
     * cả Insights lẫn Business Summary - không bắn lại nguyên bộ truy vấn cho
     * khối thứ hai của cùng một màn hình.
     */
    buildInsights(facts) {
        // "Chu kỳ sôi động nhất": cộng lượt mua theo billing_cycle của gói.
        const cycleTotals = new Map();
        facts.forEach(f => {
            if (!f.billingCycle) return;
            cycleTotals.set(f.billingCycle, (cycleTotals.get(f.billingCycle) || 0) + f.created);
        });
        let topCycle = null;
        cycleTotals.forEach((total, cycle) => {
            if (total > 0 && (!topCycle || total > topCycle.total)) topCycle = { cycle, total };
        });

        const money = v => `$${Number(v).toFixed(2)}`;
        const build = (key, label, fact, value, detail) => ({
            key,
            label,
            available: !!fact,
            planId: fact ? fact.planId : null,
            subject: fact ? fact.planName : null,
            value: fact ? value : null,
            detail: fact ? detail : 'Not enough data in this period.'
        });

        const topRevenue = this.pickTop(facts, f => f.revenue);
        const topGrowth = this.pickTop(facts, f => f.growthRate);
        const topRenewal = this.pickTop(facts, f => f.renewalRate);
        const topChurn = this.pickTop(facts, f => f.churnRate);

        return [
            build('highestRevenuePlan', 'Highest Revenue Plan', topRevenue,
                topRevenue && money(topRevenue.revenue),
                topRevenue && `${topRevenue.created} payment(s) in this period`),
            build('fastestGrowingPlan', 'Fastest Growing Plan', topGrowth,
                topGrowth && `+${topGrowth.growthRate}%`,
                topGrowth && `${topGrowth.previousCreated} → ${topGrowth.created} new subscriptions vs previous period`),
            build('highestRenewalRate', 'Highest Renewal Rate', topRenewal,
                topRenewal && `${topRenewal.renewalRate}%`,
                topRenewal && `${topRenewal.renewals} of ${topRenewal.dueForRenewal} due renewed`),
            build('highestChurn', 'Highest Churn', topChurn,
                topChurn && `${topChurn.churnRate}%`,
                topChurn && `${topChurn.cancelled} cancelled of ${topChurn.activeAtStart} active at start`),
            {
                key: 'mostActiveBillingCycle',
                label: 'Most Active Billing Cycle',
                available: !!topCycle,
                planId: null,
                subject: topCycle ? `${topCycle.cycle.charAt(0).toUpperCase()}${topCycle.cycle.slice(1)}` : null,
                value: topCycle ? `${topCycle.total}` : null,
                detail: topCycle ? 'new subscriptions in this period' : 'Not enough data in this period.'
            }
        ];
    }

    // ==================================================================
    // 5b. BUSINESS SUMMARY
    //
    // Diễn giải số liệu thành CÂU TIẾNG NGƯỜI cho lãnh đạo đọc lướt:
    // xu hướng doanh thu, gia hạn, người mua mới, rủi ro và một khuyến nghị.
    //
    // Toàn bộ việc chọn câu nằm ở đây - giao diện KHÔNG ghép chuỗi, KHÔNG so
    // sánh ngưỡng, KHÔNG quyết định câu nào được hiện.
    //
    // Nguyên tắc: mỗi câu phải TRUY VẾT được về một con số có thật (đính kèm ở
    // trường `value`/`detail`). Không có câu nào được suy đoán hay tô hồng.
    // ==================================================================

    /** Ngưỡng đọc hiểu số liệu - khai báo một chỗ để dễ chỉnh, không rải trong câu chữ. */
    get summaryThresholds() {
        return {
            strongRenewalRate: 80,   // % - từ mức này coi là giữ chân tốt
            riskyChurnIncrease: 1,   // điểm % - churn tăng quá mức này là đáng lưu ý
            meaningfulGrowth: 5      // % - dưới mức này coi như đi ngang
        };
    }

    /** Nhãn kỳ so sánh, để câu chữ nói đúng "so với tháng trước"/"so với kỳ trước". */
    comparisonLabel(period) {
        switch (period.key) {
            case 'today': return 'yesterday';
            case 'yesterday': return 'the day before';
            case 'this_month': return 'last month';
            case 'last_month': return 'the month before';
            case 'this_year': return 'last year';
            case 'last_7_days': return 'the previous 7 days';
            case 'last_30_days': return 'the previous 30 days';
            default: return 'the previous period';
        }
    }

    planLabel(fact) {
        return fact ? this.planDisplayLabel(fact.planName, fact.billingCycle) : null;
    }

    /**
     * Khuyến nghị - suy ra theo một chuỗi quy tắc CÓ THỨ TỰ, không phải câu
     * chung chung. Mỗi khuyến nghị luôn kèm lý do bằng số ở `detail`.
     */
    buildRecommendation(facts) {
        const t = this.summaryThresholds;

        // 1. Đang chảy máu khách ở một gói -> ưu tiên giữ chân trước khi bán thêm.
        const risky = this.pickTop(facts, f => f.churnChange);
        if (risky && risky.churnChange >= t.riskyChurnIncrease) {
            return {
                text: `Prioritise retention on ${this.planLabel(risky)} before pushing new sign-ups.`,
                detail: `Churn there rose ${risky.churnChange} points to ${risky.churnRate}%`
                    + ` (${risky.cancelled} cancelled of ${risky.activeAtStart} active at start).`
            };
        }

        // 2. Có gói giữ chân tốt mà vẫn còn ít người mua -> đáng đẩy mạnh.
        const promotable = facts
            .filter(f => f.price > 0 && f.renewalRate >= t.strongRenewalRate)
            .sort((a, b) => b.renewalRate - a.renewalRate)[0];
        if (promotable) {
            return {
                text: `Consider promoting ${this.planLabel(promotable)}.`,
                detail: `It renews at ${promotable.renewalRate}%`
                    + ` (${promotable.renewals} of ${promotable.dueForRenewal} due) and brought`
                    + ` ${promotable.newMembers} new member(s) this period.`
            };
        }

        // 3. Không có tín hiệu giữ chân nào nổi bật -> bám vào gói đang lớn nhanh nhất.
        const growing = this.pickTop(facts, f => f.newMembers);
        if (growing) {
            return {
                text: `Keep investing in ${this.planLabel(growing)} — it is drawing the most new members.`,
                detail: `${growing.newMembers} new member(s) this period`
                    + ` versus ${growing.previousNewMembers} in the previous one.`
            };
        }

        // 4. Chưa có gì để khuyến nghị thì nói thẳng, không bịa lời khuyên.
        return {
            text: 'No action recommended yet.',
            detail: 'There is not enough activity in this period to draw a conclusion.'
        };
    }

    /**
     * Business Summary - 5 câu tóm tắt, CHỈ ĐỌC.
     *
     * Nhận sẵn `metrics` và `facts` mà Dashboard đã đọc, nên khối này KHÔNG
     * phát sinh thêm một truy vấn nào.
     */
    buildBusinessSummary(period, metrics, kpis, facts) {
        const t = this.summaryThresholds;
        const versus = this.comparisonLabel(period);

        // 1. Xu hướng doanh thu - lấy thẳng chỉ số Revenue Growth đã tính.
        const growth = metrics.revenueGrowth;
        const growthAbs = Math.abs(growth.current);
        const revenueTrend = {
            key: 'revenueTrend',
            label: 'Revenue Trend',
            trend: growth.trend,
            value: `${growth.current > 0 ? '+' : ''}${growth.current}%`,
            text: growthAbs < t.meaningfulGrowth
                ? `Revenue held roughly flat compared with ${versus}.`
                : `Revenue is ${growth.current > 0 ? 'up' : 'down'} ${growthAbs}% compared with ${versus}.`,
            detail: `${kpis.revenue.current.toFixed(2)} this period versus`
                + ` ${kpis.revenue.previous.toFixed(2)} in ${versus}.`
        };

        // 2. Gia hạn.
        const renewal = metrics.renewalRate;
        const renewalItem = {
            key: 'renewal',
            label: 'Renewal',
            trend: renewal.trend,
            value: `${renewal.current}%`,
            text: renewal.current > 0
                ? `Renewal rate reached ${renewal.current}%.`
                : 'No subscriptions came up for renewal in this period.',
            detail: `${kpis.renewals.current} renewal(s) against the subscriptions that fell due.`
        };

        // 3. Người mua mới - gói thu hút nhiều thành viên mới nhất.
        const topNew = this.pickTop(facts, f => f.newMembers);
        const subscribers = {
            key: 'subscribers',
            label: 'Subscribers',
            trend: kpis.newSubscribers.trend,
            value: topNew ? `+${topNew.newMembers}` : `+${kpis.newSubscribers.current}`,
            text: topNew
                ? `${this.planLabel(topNew)} gained ${topNew.newMembers} new member(s) this period.`
                : 'No new members joined in this period.',
            detail: topNew
                ? `Previous period: ${topNew.previousNewMembers} new member(s).`
                : `${kpis.newSubscribers.current} new subscription(s) recorded overall.`
        };

        // 4. Rủi ro - gói có churn tăng mạnh nhất.
        const risky = this.pickTop(facts, f => f.churnChange);
        const risk = {
            key: 'risk',
            label: 'Risk',
            trend: risky ? 'down' : 'flat',
            value: risky ? `+${risky.churnChange} pts` : null,
            text: risky
                ? `${this.planLabel(risky)} churn increased by ${risky.churnChange} points.`
                : 'No plan showed a rise in churn this period.',
            detail: risky
                ? `Now ${risky.churnRate}%, up from ${risky.previousChurnRate}%.`
                : 'Cancellations were flat or lower across every plan.'
        };

        // 5. Khuyến nghị.
        const recommendation = this.buildRecommendation(facts);

        return [
            revenueTrend,
            renewalItem,
            subscribers,
            risk,
            { key: 'recommendation', label: 'Recommendation', trend: 'flat', value: null, ...recommendation }
        ];
    }

    // ==================================================================
    // 6. RECENT ACTIVITIES
    //
    // Dòng thời gian được SUY RA từ chính bảng subscription - không có hệ
    // thống nhật ký thứ hai nào được dựng thêm.
    // ==================================================================

    /**
     * Phân loại một lần tạo dòng thành sự kiện có tên:
     *   - chưa có dòng nào trước đó        -> subscription created
     *   - cùng gói với dòng liền trước     -> renewal
     *   - gói đắt hơn / rẻ hơn             -> upgrade / downgrade
     * Kèm cờ `manual` cho thao tác không đi qua Stripe (admin làm tay).
     */
    classifyCreation(row, previous) {
        const manual = !row.stripe_session_id;
        if (!previous) return { type: 'created', label: 'Subscription created', manual };
        if (String(previous.plan_id) === String(row.plan_id)) {
            return { type: 'renewal', label: 'Renewal', manual };
        }
        const before = Number(previous['plan.price'] ?? (previous.plan && previous.plan.price)) || 0;
        const after = Number(row['plan.price'] ?? (row.plan && row.plan.price)) || 0;
        return after >= before
            ? { type: 'upgrade', label: 'Upgrade', manual }
            : { type: 'downgrade', label: 'Downgrade', manual };
    }

    async getRecentActivities(period, limit = 20) {
        const rows = await this.source.findRecentSubscriptionEvents(period.start, period.end, limit);
        if (rows.length === 0) return [];

        const plain = rows.map(r => this.framework.plain(r));
        const userIds = [...new Set(plain.map(r => r.user_id))];
        const timeline = (await this.source.findTimelineForUsers(userIds)).map(r => this.framework.plain(r));

        // Dòng liền TRƯỚC của mỗi bản ghi, theo từng người dùng.
        const byUser = new Map();
        timeline.forEach(r => {
            if (!byUser.has(r.user_id)) byUser.set(r.user_id, []);
            byUser.get(r.user_id).push(r);
        });
        const previousOf = row => {
            const list = byUser.get(row.user_id) || [];
            const index = list.findIndex(r => String(r.id) === String(row.id));
            return index > 0 ? list[index - 1] : null;
        };

        const who = row => {
            const user = row.user || {};
            const profile = user.profile || null;
            const name = profile && (profile.first_name || profile.last_name)
                ? [profile.first_name, profile.last_name].filter(Boolean).join(' ')
                : user.username;
            return { userId: row.user_id, name: name || 'Unknown member', email: user.email || null };
        };

        const events = [];
        plain.forEach(row => {
            const planName = row.plan ? row.plan.name : 'Unknown plan';

            if (row.created_at >= period.start && row.created_at < period.end) {
                const kind = this.classifyCreation(row, previousOf(row));
                events.push({
                    id: `${row.id}:${kind.type}`,
                    subscriptionId: row.id,
                    at: row.created_at,
                    type: kind.type,
                    label: kind.label,
                    manual: kind.manual,
                    planName,
                    amount: row.amount_paid === null ? null : Number(row.amount_paid),
                    member: who(row)
                });
            }

            if (row.cancelled_at && row.cancelled_at >= period.start && row.cancelled_at < period.end) {
                events.push({
                    id: `${row.id}:cancellation`,
                    subscriptionId: row.id,
                    at: row.cancelled_at,
                    type: 'cancellation',
                    label: 'Cancellation',
                    manual: !row.stripe_session_id,
                    planName,
                    amount: null,
                    member: who(row)
                });
            }
        });

        return events
            .sort((a, b) => new Date(b.at) - new Date(a.at))
            .slice(0, limit);
    }

    // ==================================================================
    // 5. ĐẦU VÀO CỦA API (điểm vào duy nhất cho controller)
    // ==================================================================

    /**
     * Phân giải Time Filter + kiểm quyền admin bằng CHÍNH các hàm của phần vận
     * hành, rồi trả về chỉ số/biểu đồ. Controller chỉ việc chuyển tiếp.
     */
    resolveRequest(filters = {}, access) {
        const framework = this.framework;
        framework.assertIsAdmin(access);
        return framework.resolvePeriod(filters.period, { from: filters.from, to: filters.to });
    }

    presentPeriod(period) {
        return {
            key: period.key,
            start: period.start,
            end: period.end,
            previousStart: period.previousStart,
            previousEnd: period.previousEnd
        };
    }

    async getMetricsPayload(filters, access) {
        const period = this.resolveRequest(filters, access);
        const result = await this.getSaasMetrics(period);
        return { period: this.presentPeriod(period), ...result };
    }

    async getChartsPayload(filters, access) {
        const period = this.resolveRequest(filters, access);
        const charts = await this.getCharts(period);
        return { period: this.presentPeriod(period), revenueSource: this.revenueSource, charts };
    }

    /** Tổng quan: chỉ số + biểu đồ trong MỘT request, cùng MỘT kỳ thời gian. */
    async getOverviewPayload(filters, access) {
        const period = this.resolveRequest(filters, access);
        const [metrics, charts] = await Promise.all([
            this.getSaasMetrics(period),
            this.getCharts(period)
        ]);
        return { period: this.presentPeriod(period), ...metrics, charts };
    }

    /**
     * TOÀN BỘ Dashboard trong ĐÚNG MỘT request (Sprint 10 Part 2.1):
     * KPI vận hành + chỉ số SaaS + 4 biểu đồ + Insights + Recent Activities.
     *
     * Một lần đổi Time Filter = một lần gọi API = mọi widget cùng cập nhật, và
     * quan trọng hơn: tất cả cùng đọc MỘT kỳ thời gian đã phân giải, nên không
     * có widget nào lệch kỳ so với widget bên cạnh.
     *
     * KPI vận hành lấy qua computeDashboardKpis() của phần vận hành - không có
     * bản sao phép đếm thứ hai ở tầng analytics.
     */
    async getDashboardPayload(filters, access) {
        const period = this.resolveRequest(filters, access);
        const framework = this.framework;
        const activityLimit = (await framework.getAdminPageSize()) || 20;

        const [kpis, saas, charts, planFacts, recentActivities] = await Promise.all([
            framework.computeDashboardKpis(period),
            this.getSaasMetrics(period),
            this.getCharts(period),
            // Bảng số liệu theo gói đọc ĐÚNG MỘT LẦN rồi dùng cho cả Insights
            // lẫn Business Summary.
            this.buildPlanFacts(period),
            this.getRecentActivities(period, activityLimit)
        ]);

        const metrics = saas.metrics;
        const insights = this.buildInsights(planFacts);
        const businessSummary = this.buildBusinessSummary(period, metrics, kpis, planFacts);

        // "Không có dữ liệu" được QUYẾT ĐỊNH Ở SERVER để mọi widget nhất quán -
        // giao diện không tự đoán trạng thái rỗng theo từng biểu đồ.
        const hasData = kpis.totalSubscribers.current > 0
            || kpis.newSubscribers.current > 0
            || kpis.revenue.current > 0
            || charts.planDistribution.total > 0
            || recentActivities.length > 0;

        return {
            period: this.presentPeriod(period),
            revenueSource: this.revenueSource,
            hasData,
            kpis,
            metrics,
            businessSummary,
            charts,
            insights,
            recentActivities
        };
    }
}

module.exports = new MembershipAnalyticsService();
