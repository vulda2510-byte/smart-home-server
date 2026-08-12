// public/js/admin-membership-dashboard.js
// Admin > Membership Dashboard (Sprint 10 Part 2.1 - Analytics Dashboard UI).
//
// ------------------------------------------------------------------------
// MỘT lần đổi Time Filter  ->  MỘT lần gọi /analytics/dashboard  ->  cập nhật
// TẤT CẢ widget từ đúng payload đó. Không widget nào tự gọi API riêng.
//
// KHÔNG TÍNH TOÁN Ở ĐÂY: giá trị, chênh lệch, phần trăm, chiều tăng/giảm
// (`trend`), tỉ lệ của biểu đồ tròn, tăng trưởng ròng và các câu Insight đều do
// MembershipAnalyticsService trả về sẵn. File này chỉ định dạng và vẽ.
// ------------------------------------------------------------------------

(function () {
    'use strict';

    const kpiGrid = document.getElementById('msKpiGrid');
    if (!kpiGrid) return;

    const metricGrid = document.getElementById('msMetricGrid');
    const periodSelect = document.getElementById('msPeriod');
    const fromField = document.getElementById('msFromField');
    const toField = document.getElementById('msToField');
    const fromInput = document.getElementById('msFrom');
    const toInput = document.getElementById('msTo');
    const applyBtn = document.getElementById('msApply');
    const rangeHint = document.getElementById('msPeriodRange');
    const emptyState = document.getElementById('msEmptyState');
    const body = document.getElementById('msDashboardBody');
    const legendBox = document.getElementById('msDistributionLegend');
    const summaryBox = document.getElementById('msSummary');
    const insightBox = document.getElementById('msInsights');
    const activityBox = document.getElementById('msActivities');

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));

    // ------------------------------------------------------------------
    // Định dạng hiển thị
    // ------------------------------------------------------------------

    const COUNT = v => Number(v).toLocaleString();
    const MONEY = v => `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const PERCENT = v => `${Number(v).toFixed(2)}%`;

    const KPI_FORMAT = { revenue: MONEY };
    const METRIC_FORMAT = {
        mrr: MONEY, arr: MONEY, arpu: MONEY,
        churnRate: PERCENT, renewalRate: PERCENT, revenueGrowth: PERCENT
    };

    // Churn tăng là XẤU, giảm là tốt - ngược với mọi thẻ còn lại. Khai báo đúng
    // một lần ở đây thay vì rải điều kiện khắp chỗ vẽ.
    const LOWER_IS_BETTER = { churnRate: true, cancellations: true, expired: true };

    const ARROW = { up: '▲', down: '▼', flat: '■' };

    const PALETTE = {
        gold: '#c5a059', goldSoft: 'rgba(197, 160, 89, 0.20)',
        green: '#1b6b3a', greenSoft: 'rgba(27, 107, 58, 0.20)',
        red: '#b3261e', redSoft: 'rgba(179, 38, 30, 0.20)',
        slate: '#5a6472', slateSoft: 'rgba(90, 100, 114, 0.20)',
        sand: '#d8c9a8', ink: '#2f3640'
    };
    const PIE_COLORS = [PALETTE.gold, PALETTE.green, PALETTE.slate, PALETTE.red, PALETTE.sand, PALETTE.ink];

    const charts = {};
    let currentPeriod = null;

    function formatDate(iso) {
        if (!iso) return '';
        return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    }

    function formatDateTime(iso) {
        if (!iso) return '';
        return new Date(iso).toLocaleString(undefined, {
            month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
        });
    }

    /** YYYY-MM-DD theo giờ địa phương (toISOString sẽ đổi về UTC và lệch ngày). */
    function isoDay(value) {
        const d = new Date(value);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function syncCustomFields() {
        const isCustom = periodSelect.value === 'custom';
        fromField.hidden = !isCustom;
        toField.hidden = !isCustom;
    }

    // ------------------------------------------------------------------
    // Section 2 - thẻ KPI
    // ------------------------------------------------------------------

    /**
     * `trend` LUÔN lấy từ server. Ở đây chỉ quyết định trend đó là tin tốt hay
     * tin xấu (để tô màu) - đó là cách đọc của từng chỉ số, không phải phép tính.
     */
    function paintCard(card, comparison, format) {
        const key = card.dataset.kpi || card.dataset.metric;
        const trend = comparison.trend || 'flat';
        const good = trend === 'flat'
            ? 'flat'
            : (LOWER_IS_BETTER[key] ? trend === 'down' : trend === 'up');
        const cls = good === 'flat' ? 'kpi-flat' : (good ? 'kpi-up' : 'kpi-down');

        card.querySelector('.kpi-card-value').textContent = format(comparison.current);

        const el = card.querySelector('.kpi-card-compare');
        el.className = `kpi-card-compare ${cls}`;
        const diff = comparison.difference;
        el.textContent = `${ARROW[trend]} ${diff > 0 ? '+' : ''}${format(diff)}`
            + ` (${comparison.percentChange > 0 ? '+' : ''}${comparison.percentChange}%) vs previous`;
    }

    function renderKpis(kpis, metrics) {
        Object.entries(kpis).forEach(([key, comparison]) => {
            const card = kpiGrid.querySelector(`[data-kpi="${key}"]`);
            if (card) paintCard(card, comparison, KPI_FORMAT[key] || COUNT);
        });
        Object.entries(metrics).forEach(([key, comparison]) => {
            const card = metricGrid.querySelector(`[data-metric="${key}"]`);
            if (card) paintCard(card, comparison, METRIC_FORMAT[key] || COUNT);
        });
    }

    // ------------------------------------------------------------------
    // Section 3 + 7 - biểu đồ (tooltip / hover / legend / responsive)
    // ------------------------------------------------------------------

    const baseOptions = {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { intersect: false, mode: 'index' },
        plugins: {
            legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } },
            tooltip: { padding: 10, displayColors: true }
        }
    };

    function draw(id, config) {
        if (typeof window.Chart === 'undefined') return;
        const canvas = document.getElementById(id);
        if (!canvas) return;
        // Huỷ biểu đồ cũ trước khi vẽ lại, nếu không Chart.js giữ lại instance
        // gắn với canvas và lần đổi filter thứ hai sẽ ném lỗi.
        if (charts[id]) charts[id].destroy();
        charts[id] = new window.Chart(canvas, config);
    }

    function drawRevenueVsMrr(series) {
        const [revenue, mrr] = series.datasets;
        draw('msRevenueMrrChart', {
            type: 'line',
            data: {
                labels: series.labels,
                datasets: [
                    {
                        label: revenue.label, data: revenue.data,
                        borderColor: PALETTE.gold, backgroundColor: PALETTE.goldSoft,
                        fill: true, tension: 0.3, pointRadius: 2, pointHoverRadius: 5
                    },
                    {
                        label: mrr.label, data: mrr.data,
                        borderColor: PALETTE.green, backgroundColor: PALETTE.greenSoft,
                        fill: false, tension: 0.3, borderDash: [6, 4], pointRadius: 2, pointHoverRadius: 5
                    }
                ]
            },
            options: {
                ...baseOptions,
                plugins: {
                    ...baseOptions.plugins,
                    tooltip: {
                        ...baseOptions.plugins.tooltip,
                        callbacks: { label: c => `${c.dataset.label}: ${MONEY(c.parsed.y)}` }
                    }
                },
                scales: { y: { beginAtZero: true, ticks: { callback: v => `$${v}` } } }
            }
        });
    }

    function drawRenewalsVsCancellations(series) {
        const [renewals, cancellations] = series.datasets;
        draw('msRenewalChart', {
            type: 'bar',
            data: {
                labels: series.labels,
                datasets: [
                    { label: renewals.label, data: renewals.data, backgroundColor: PALETTE.green },
                    { label: cancellations.label, data: cancellations.data, backgroundColor: PALETTE.red }
                ]
            },
            options: { ...baseOptions, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
        });
    }

    function drawSubscriberGrowth(series) {
        const [created, cancelled, net] = series.datasets;
        draw('msGrowthChart', {
            type: 'line',
            data: {
                labels: series.labels,
                datasets: [
                    {
                        label: created.label, data: created.data,
                        borderColor: PALETTE.green, backgroundColor: PALETTE.greenSoft,
                        fill: true, tension: 0.3, pointRadius: 2
                    },
                    {
                        label: cancelled.label, data: cancelled.data,
                        borderColor: PALETTE.red, backgroundColor: PALETTE.redSoft,
                        fill: true, tension: 0.3, pointRadius: 2
                    },
                    {
                        label: net.label, data: net.data,
                        borderColor: PALETTE.slate, backgroundColor: PALETTE.slateSoft,
                        fill: true, tension: 0.3, pointRadius: 2, borderDash: [5, 4]
                    }
                ]
            },
            options: { ...baseOptions, scales: { y: { ticks: { precision: 0 } } } }
        });
    }

    function drawDistribution(distribution) {
        draw('msDistributionChart', {
            type: 'doughnut',
            data: {
                labels: distribution.labels,
                datasets: [{
                    label: distribution.datasets[0].label,
                    data: distribution.datasets[0].data,
                    backgroundColor: distribution.labels.map((_, i) => PIE_COLORS[i % PIE_COLORS.length])
                }]
            },
            options: {
                ...baseOptions,
                cutout: '58%',
                onClick: (evt, elements) => {
                    if (!elements.length) return;
                    const slice = distribution.slices[elements[0].index];
                    if (slice) openSubscriptions({ planId: slice.planId });
                }
            }
        });

        // Tỉ lệ % do server tính sẵn - không chia lại ở đây.
        legendBox.innerHTML = distribution.slices.length
            ? `<ul class="chart-legend">${distribution.slices.map((s, i) => `
                <li>
                    <button type="button" class="chart-legend-row" data-plan-id="${esc(s.planId)}">
                        <span class="chart-legend-dot" style="background:${PIE_COLORS[i % PIE_COLORS.length]}"></span>
                        <span class="chart-legend-label">${esc(s.label)}${s.isFree ? ' <em>(free)</em>' : ''}</span>
                        <span class="chart-legend-value">${esc(s.subscribers)} · ${esc(s.share)}%</span>
                    </button>
                </li>`).join('')}</ul>`
            : '<p class="text-muted">No active subscriptions.</p>';

        legendBox.querySelectorAll('[data-plan-id]').forEach(btn => {
            btn.addEventListener('click', () => openSubscriptions({ planId: btn.dataset.planId }));
        });
    }

    // ------------------------------------------------------------------
    // Business Summary
    //
    // Câu chữ, ngưỡng và chiều mũi tên đều do service quyết định - ở đây chỉ
    // chọn biểu tượng theo `trend` và in ra.
    // ------------------------------------------------------------------

    function renderSummary(items) {
        summaryBox.innerHTML = items.map(item => {
            const trend = item.trend || 'flat';
            const cls = trend === 'up' ? 'summary-up' : (trend === 'down' ? 'summary-down' : 'summary-flat');
            return `
                <div class="summary-row">
                    <span class="summary-label">${esc(item.label)}</span>
                    <span class="summary-text">
                        <span class="summary-arrow ${cls}">${ARROW[trend]}</span>
                        ${esc(item.text)}
                        ${item.value ? `<span class="summary-value ${cls}">${esc(item.value)}</span>` : ''}
                    </span>
                    <span class="summary-detail">${esc(item.detail)}</span>
                </div>`;
        }).join('');
    }

    // ------------------------------------------------------------------
    // Section 4 - Insights
    // ------------------------------------------------------------------

    function renderInsights(insights) {
        insightBox.innerHTML = insights.map(i => `
            <div class="insight-card ${i.available ? '' : 'insight-card-muted'}">
                <span class="insight-label">${esc(i.label)}</span>
                ${i.available ? `
                    <span class="insight-subject">${esc(i.subject)}</span>
                    <span class="insight-value">${esc(i.value)}</span>
                ` : '<span class="insight-subject">—</span>'}
                <span class="insight-detail">${esc(i.detail)}</span>
            </div>
        `).join('');
    }

    // ------------------------------------------------------------------
    // Section 5 - Recent Activities
    // ------------------------------------------------------------------

    const ACTIVITY_ICON = {
        created: 'fa-circle-plus',
        renewal: 'fa-rotate',
        upgrade: 'fa-arrow-up',
        downgrade: 'fa-arrow-down',
        cancellation: 'fa-circle-xmark'
    };

    function renderActivities(activities) {
        if (!activities.length) {
            activityBox.innerHTML = '<p class="text-muted">No activity in this period.</p>';
            return;
        }
        activityBox.innerHTML = `<ol class="timeline">${activities.map(a => `
            <li class="timeline-item timeline-${esc(a.type)}">
                <span class="timeline-icon"><i class="fa-solid ${ACTIVITY_ICON[a.type] || 'fa-circle'}"></i></span>
                <div class="timeline-body">
                    <div class="timeline-head">
                        <strong>${esc(a.label)}</strong>
                        ${a.manual ? '<span class="timeline-chip">Manual admin action</span>' : ''}
                        <span class="timeline-time">${esc(formatDateTime(a.at))}</span>
                    </div>
                    <div class="timeline-meta">
                        ${esc(a.member.name)} · ${esc(a.planName)}
                        ${a.amount !== null ? ` · ${MONEY(a.amount)}` : ''}
                    </div>
                </div>
                <a class="timeline-link" href="/admin/membership/subscriptions/${encodeURIComponent(a.subscriptionId)}">View</a>
            </li>`).join('')}</ol>`;
    }

    // ------------------------------------------------------------------
    // Section 8 - điều hướng sang bảng Subscription Management
    // ------------------------------------------------------------------

    /** Mở bảng quản trị có sẵn, mang theo bộ lọc tương ứng. */
    function openSubscriptions(filters) {
        const params = new URLSearchParams();
        Object.entries(filters || {}).forEach(([k, v]) => {
            if (v !== undefined && v !== null && v !== '') params.set(k, v);
        });
        window.location.href = `/admin/membership/subscriptions?${params.toString()}`;
    }

    function periodRangeFilters() {
        if (!currentPeriod) return {};
        return {
            dateFrom: isoDay(currentPeriod.start),
            dateTo: isoDay(new Date(new Date(currentPeriod.end).getTime() - 1))
        };
    }

    /**
     * Thẻ KPI -> bộ lọc tương ứng của bảng.
     *
     * Chỉ ánh xạ sang những bộ lọc mà bảng THẬT SỰ có (trạng thái, khoảng ngày,
     * sắp xếp). Các thẻ không có bộ lọc tương đương (vd Renewals - bảng không
     * lọc theo cờ gia hạn) vẫn mở bảng theo đúng khoảng thời gian đang xem,
     * thay vì bịa ra một tham số mà máy chủ sẽ bỏ qua.
     */
    const KPI_FILTERS = {
        totalSubscribers: () => ({ status: 'active' }),
        activePremium: () => ({ status: 'active' }),
        newSubscribers: () => ({ ...periodRangeFilters(), sort: 'newest' }),
        renewals: () => ({ ...periodRangeFilters(), sort: 'newest' }),
        revenue: () => ({ ...periodRangeFilters(), sort: 'amount' }),
        expired: () => ({ ...periodRangeFilters(), status: 'expired' }),
        cancellations: () => ({ ...periodRangeFilters(), status: 'cancelled' }),
        mrr: () => ({ status: 'active' }),
        arr: () => ({ status: 'active' }),
        arpu: () => ({ status: 'active' }),
        churnRate: () => ({ ...periodRangeFilters(), status: 'cancelled' }),
        renewalRate: () => ({ ...periodRangeFilters(), sort: 'end_date' }),
        revenueGrowth: () => ({ ...periodRangeFilters(), sort: 'amount' })
    };

    document.querySelectorAll('.kpi-card-action').forEach(card => {
        card.addEventListener('click', () => {
            const key = card.dataset.kpi || card.dataset.metric;
            const build = KPI_FILTERS[key];
            openSubscriptions(build ? build() : {});
        });
    });

    // ------------------------------------------------------------------
    // Section 6 - Quick Actions (export dùng lại Export Engine có sẵn)
    // ------------------------------------------------------------------

    document.querySelectorAll('[data-export]').forEach(btn => {
        btn.addEventListener('click', () => {
            const params = new URLSearchParams({ format: btn.dataset.export });
            Object.entries(periodRangeFilters()).forEach(([k, v]) => params.set(k, v));
            // Điều hướng thẳng để trình duyệt nhận dòng chảy file và tự lưu -
            // fetch vào bộ nhớ rồi tạo blob sẽ phá đúng mục đích streaming.
            window.location.href = `/api/v1/membership/analytics/export?${params.toString()}`;
            if (window.AppNotify) window.AppNotify.success('Preparing your export…');
        });
    });

    // ------------------------------------------------------------------
    // Nạp dữ liệu - MỘT request cho toàn bộ trang
    // ------------------------------------------------------------------

    function setLoading() {
        document.querySelectorAll('.kpi-card-value').forEach(el => { el.textContent = '…'; });
    }

    function setFailed() {
        document.querySelectorAll('.kpi-card-value').forEach(el => { el.textContent = '—'; });
    }

    function showEmptyState(isEmpty) {
        emptyState.hidden = !isEmpty;
        body.hidden = isEmpty;
        if (isEmpty) {
            // Huỷ biểu đồ cũ để canvas ẩn đi không giữ lại dữ liệu kỳ trước.
            Object.keys(charts).forEach(id => { charts[id].destroy(); delete charts[id]; });
        }
    }

    async function load() {
        const params = new URLSearchParams();
        params.set('period', periodSelect.value);
        if (periodSelect.value === 'custom') {
            if (!fromInput.value || !toInput.value) return;
            params.set('from', fromInput.value);
            params.set('to', toInput.value);
        }

        setLoading();

        try {
            const res = await fetch(`/api/v1/membership/analytics/dashboard?${params.toString()}`);
            const payload = await res.json();

            if (!res.ok || !payload.success) {
                setFailed();
                if (window.AppNotify) window.AppNotify.error(payload.message || 'Could not load the dashboard.');
                return;
            }

            const data = payload.data;
            currentPeriod = data.period;

            const endInclusive = new Date(new Date(data.period.end).getTime() - 1);
            rangeHint.textContent = `${formatDate(data.period.start)} — ${formatDate(endInclusive)}`
                + ` compared with ${formatDate(data.period.previousStart)} — ${formatDate(data.period.previousEnd)}`;

            showEmptyState(!data.hasData);
            if (!data.hasData) return;

            // Mọi widget dùng CHUNG payload này - không có lần fetch thứ hai.
            renderSummary(data.businessSummary);
            renderKpis(data.kpis, data.metrics);
            drawRevenueVsMrr(data.charts.revenueVsMrr);
            drawRenewalsVsCancellations(data.charts.renewalsVsCancellations);
            drawDistribution(data.charts.planDistribution);
            drawSubscriberGrowth(data.charts.subscriberGrowth);
            renderInsights(data.insights);
            renderActivities(data.recentActivities);
        } catch (_) {
            setFailed();
            if (window.AppNotify) window.AppNotify.error('Could not load the dashboard.');
        }
    }

    periodSelect.addEventListener('change', () => {
        syncCustomFields();
        if (periodSelect.value !== 'custom') load();
    });
    applyBtn.addEventListener('click', load);

    syncCustomFields();
    load();
})();
