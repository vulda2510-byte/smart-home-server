// public/js/admin-membership-subscriptions.js
// Admin > Subscription Management (Sprint 10 Part 1 - Membership Admin Center).

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => (v ? new Date(v).toLocaleDateString() : '—'));
    const notify = window.AppNotify || { success: (m) => alert(m), error: (m) => alert(m), confirm: (m) => Promise.resolve(confirm(m)) };

    const body = document.getElementById('subBody');
    if (!body) return;

    const shown = document.getElementById('subShown');
    const pagination = document.getElementById('subPagination');

    const filters = {
        search: document.getElementById('subSearch'),
        status: document.getElementById('subFilterStatus'),
        planId: document.getElementById('subFilterPlan'),
        billingCycle: document.getElementById('subFilterBillingCycle'),
        dateFrom: document.getElementById('subFilterFrom'),
        dateTo: document.getElementById('subFilterTo'),
        sort: document.getElementById('subFilterSort')
    };
    const resetBtn = document.getElementById('subReset');

    const actionMenu = document.getElementById('subActionMenu');
    const planModal = document.getElementById('subPlanModal');
    const planModalTitle = document.getElementById('subPlanModalTitle');
    const planModalSelect = document.getElementById('subPlanModalSelect');
    const planModalSave = document.getElementById('subPlanModalSave');
    const planModalClose = document.getElementById('subPlanModalClose');
    const planModalResult = document.getElementById('subPlanModalResult');

    const historyModal = document.getElementById('subHistoryModal');
    const historyModalBody = document.getElementById('subHistoryModalBody');
    const historyModalClose = document.getElementById('subHistoryModalClose');

    const LIMIT = 20;
    let page = 1;
    let searchTimer = null;
    let activeRow = null;
    let activeAction = null;

    /**
     * Nhận bộ lọc từ ĐƯỜNG DẪN (Sprint 10 Part 2.1).
     *
     * Dashboard điều hướng sang đây kèm ?status=/planId=/dateFrom=... khi admin
     * bấm vào một thẻ KPI hay một lát của biểu đồ tròn. Chỉ đổ giá trị vào
     * đúng các ô lọc CÓ SẴN rồi để luồng tải bình thường chạy tiếp - không có
     * đường tải dữ liệu thứ hai, và tham số lạ bị bỏ qua.
     */
    function applyFiltersFromUrl() {
        const params = new URLSearchParams(window.location.search);
        let applied = false;

        Object.entries(filters).forEach(([key, el]) => {
            if (!params.has(key)) return;
            const value = params.get(key);
            // Với ô chọn: chỉ nhận giá trị thật sự nằm trong danh sách.
            if (el.tagName === 'SELECT' && !Array.from(el.options).some(o => o.value === value)) return;
            el.value = value;
            applied = true;
        });

        return applied;
    }

    // ---------------------------------------------------------------
    // Truy vấn
    // ---------------------------------------------------------------
    function filterParams() {
        const params = new URLSearchParams();
        Object.entries(filters).forEach(([key, el]) => {
            const value = (el.value || '').trim();
            if (value) params.set(key, value);
        });
        return params;
    }

    function statusBadge(item) {
        return `<span class="sub-status sub-status-${item.status}">${esc(item.statusLabel)}</span>`;
    }

    function rowHtml(item) {
        return `
            <tr data-id="${esc(item.id)}">
                <td class="text-mono text-sm">${esc(item.id.slice(0, 8))}…</td>
                <td>${esc(item.userName)}</td>
                <td>${esc(item.email || '—')}</td>
                <td>${esc(item.planName)}</td>
                <td>${esc(item.billingCycleLabel || '—')}</td>
                <td>${item.amountPaid === null ? '—' : `$${Number(item.amountPaid).toFixed(2)}`}</td>
                <td>${item.autoRenew ? 'Yes' : 'No'}</td>
                <td>${esc(shortDate(item.startDate))}</td>
                <td>${esc(shortDate(item.endDate))}</td>
                <td>${statusBadge(item)}</td>
                <td>${esc(shortDate(item.createdAt))}</td>
                <td>${esc(shortDate(item.updatedAt))}</td>
                <td>
                    <button type="button" class="btn-gold-outline" data-act="menu" data-id="${esc(item.id)}">Actions</button>
                </td>
            </tr>`;
    }

    function renderPagination(count) {
        const pages = Math.ceil(count / LIMIT);
        if (pages <= 1) { pagination.innerHTML = ''; return; }

        let html = '';
        for (let p = 1; p <= pages; p++) {
            html += `<button type="button" class="${p === page ? 'btn-gold-solid' : 'btn-gold-outline'}" data-page="${p}">${p}</button>`;
        }
        pagination.innerHTML = html;
    }

    let ROWS = [];

    async function loadList() {
        body.innerHTML = '<tr><td colspan="13" class="text-center text-muted">Loading subscriptions…</td></tr>';
        try {
            const params = filterParams();
            params.set('page', String(page));
            params.set('limit', String(LIMIT));

            const res = await fetch(`/api/v1/membership/admin/subscriptions?${params.toString()}`);
            const data = await res.json();

            if (!res.ok || !data.success) {
                body.innerHTML = `<tr><td colspan="13" class="text-center text-muted">${esc(data.message || 'Could not load subscriptions')}</td></tr>`;
                pagination.innerHTML = '';
                return;
            }

            ROWS = data.rows;
            shown.textContent = `${data.rows.length} of ${data.count}`;
            body.innerHTML = data.rows.length
                ? data.rows.map(rowHtml).join('')
                : '<tr><td colspan="13" class="text-center text-muted">Nothing matches these filters</td></tr>';
            renderPagination(data.count);
        } catch (_) {
            body.innerHTML = '<tr><td colspan="13" class="text-center text-muted">Could not load subscriptions</td></tr>';
            pagination.innerHTML = '';
        }
    }

    function reload() { page = 1; loadList(); }

    Object.values(filters).forEach((el) => {
        if (el.id === 'subSearch') {
            el.addEventListener('input', () => {
                clearTimeout(searchTimer);
                searchTimer = setTimeout(reload, 350);
            });
        } else {
            el.addEventListener('change', reload);
        }
    });

    resetBtn.addEventListener('click', () => {
        Object.values(filters).forEach(el => { el.value = ''; });
        filters.sort.value = 'newest';
        reload();
    });

    pagination.addEventListener('click', (event) => {
        const btn = event.target.closest('button[data-page]');
        if (!btn) return;
        page = Number(btn.dataset.page);
        loadList();
    });

    // ---------------------------------------------------------------
    // Menu hành động
    // ---------------------------------------------------------------
    function closeActionMenu() {
        actionMenu.hidden = true;
        activeRow = null;
    }

    body.addEventListener('click', (event) => {
        const btn = event.target.closest('button[data-act="menu"]');
        if (!btn) return;
        activeRow = ROWS.find(r => r.id === btn.dataset.id);
        if (!activeRow) return;

        const rect = btn.getBoundingClientRect();
        actionMenu.style.top = `${window.scrollY + rect.bottom + 4}px`;
        actionMenu.style.left = `${window.scrollX + rect.left}px`;
        actionMenu.hidden = false;

        // Cancel không có nghĩa trên một subscription đã cancelled/expired.
        const cancelBtn = actionMenu.querySelector('[data-act="cancel"]');
        const renewBtn = actionMenu.querySelector('[data-act="renew"]');
        const upgradeBtn = actionMenu.querySelector('[data-act="upgrade"]');
        const downgradeBtn = actionMenu.querySelector('[data-act="downgrade"]');
        const notActive = activeRow.status !== 'active';
        cancelBtn.disabled = notActive;
        renewBtn.disabled = notActive;
        upgradeBtn.disabled = notActive;
        downgradeBtn.disabled = notActive;
    });

    document.addEventListener('click', (event) => {
        if (!actionMenu.hidden && !actionMenu.contains(event.target) && !event.target.closest('[data-act="menu"]')) {
            closeActionMenu();
        }
    });

    actionMenu.addEventListener('click', async (event) => {
        const btn = event.target.closest('button[data-act]');
        if (!btn || btn.disabled || !activeRow) return;
        const action = btn.dataset.act;
        const row = activeRow;
        closeActionMenu();

        if (action === 'view') {
            window.location.href = `/admin/membership/subscriptions/${row.id}`;
            return;
        }
        if (action === 'history') {
            openHistoryModal(row);
            return;
        }
        if (action === 'upgrade' || action === 'downgrade') {
            openPlanModal(row, action);
            return;
        }
        if (action === 'renew') {
            const ok = await notify.confirm(
                `Manually renew this subscription for ${row.userName} on the ${row.planName} plan?`,
                'CONFIRM RENEWAL'
            );
            if (!ok) return;
            await runAction(`/api/v1/membership/admin/subscriptions/${row.id}/renew`, 'POST', 'Subscription renewed.');
            return;
        }
        if (action === 'cancel') {
            const ok = await notify.confirm(
                `Cancel ${row.userName}'s ${row.planName} subscription? This cannot be undone.`,
                'CONFIRM CANCELLATION'
            );
            if (!ok) return;
            await runAction(`/api/v1/membership/admin/subscriptions/${row.id}/cancel`, 'POST', 'Subscription cancelled.');
        }
    });

    async function runAction(url, method, successMessage) {
        try {
            const res = await fetch(url, { method });
            const data = await res.json();
            if (!res.ok || !data.success) {
                notify.error(data.message || 'The action could not be completed.');
                return;
            }
            notify.success(successMessage);
            loadList();
        } catch (_) {
            notify.error('The action could not be completed.');
        }
    }

    // ---------------------------------------------------------------
    // Đổi gói (Upgrade / Downgrade)
    // ---------------------------------------------------------------
    function openPlanModal(row, direction) {
        planModalTitle.textContent = direction === 'upgrade' ? 'Upgrade Plan' : 'Downgrade Plan';
        planModalResult.textContent = '';
        planModalSave.dataset.id = row.id;

        const currentOption = Array.from(planModalSelect.options)
            .find(o => String(o.value) === String(row.planId));
        const currentPrice = currentOption ? Number(currentOption.dataset.price) : 0;

        // Lọc lựa chọn theo hướng để đúng ý nút bấm (giá cao hơn cho Upgrade,
        // thấp hơn cho Downgrade) - server vẫn chấp nhận bất kỳ gói nào, đây
        // chỉ là gợi ý hiển thị, không phải quy tắc nghiệp vụ được chặn cứng.
        Array.from(planModalSelect.options).forEach((opt) => {
            const price = Number(opt.dataset.price);
            const isSamePlan = String(opt.value) === String(row.planId);
            opt.hidden = isSamePlan
                || (direction === 'upgrade' ? price <= currentPrice : price >= currentPrice);
        });

        const firstVisible = Array.from(planModalSelect.options).find(o => !o.hidden);
        if (firstVisible) planModalSelect.value = firstVisible.value;

        planModal.hidden = false;
    }

    planModalClose.addEventListener('click', () => { planModal.hidden = true; });
    planModal.addEventListener('click', (event) => {
        if (event.target === planModal) planModal.hidden = true;
    });

    planModalSave.addEventListener('click', async () => {
        const id = planModalSave.dataset.id;
        const planId = planModalSelect.value;
        planModalResult.textContent = 'Saving…';
        try {
            const res = await fetch(`/api/v1/membership/admin/subscriptions/${id}/plan`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ planId })
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                planModalResult.textContent = data.message || 'Could not change plan.';
                return;
            }
            planModal.hidden = true;
            notify.success('Plan changed.');
            loadList();
        } catch (_) {
            planModalResult.textContent = 'Could not change plan.';
        }
    });

    // ---------------------------------------------------------------
    // Lịch sử giao dịch nhanh
    // ---------------------------------------------------------------
    function historyRowHtml(h) {
        return `<tr>
            <td>${esc(shortDate(h.createdAt))}</td>
            <td>${esc(h.planName || '—')}</td>
            <td>${h.isRenewal ? 'Renewal' : 'New / Change'}</td>
            <td>${esc(h.statusLabel)}</td>
            <td>${h.amountPaid === null ? '—' : `$${Number(h.amountPaid).toFixed(2)}`}</td>
        </tr>`;
    }

    async function openHistoryModal(row) {
        historyModal.hidden = false;
        historyModalBody.innerHTML = '<p class="text-muted">Loading…</p>';
        try {
            const res = await fetch(`/api/v1/membership/admin/subscriptions/${row.id}`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                historyModalBody.innerHTML = `<p class="text-muted">${esc(data.message || 'Could not load history')}</p>`;
                return;
            }
            const history = data.data.paymentHistory || [];
            historyModalBody.innerHTML = history.length
                ? `<table class="admin-table">
                    <thead><tr><th>Date</th><th>Plan</th><th>Type</th><th>Status</th><th>Amount</th></tr></thead>
                    <tbody>${history.map(historyRowHtml).join('')}</tbody>
                   </table>`
                : '<p class="text-muted">No transaction history yet.</p>';
        } catch (_) {
            historyModalBody.innerHTML = '<p class="text-muted">Could not load history.</p>';
        }
    }

    historyModalClose.addEventListener('click', () => { historyModal.hidden = true; });
    historyModal.addEventListener('click', (event) => {
        if (event.target === historyModal) historyModal.hidden = true;
    });

    // Đổ bộ lọc từ URL TRƯỚC lần tải đầu tiên, để trang mở ra đã đúng tập dòng
    // mà admin vừa bấm vào trên Dashboard - không tải hai lần.
    applyFiltersFromUrl();
    loadList();
})();
