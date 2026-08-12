// public/js/admin-membership-plans.js
// Admin > Membership Plans (Sprint 10 Part 3).
//
// Quản lý SẢN PHẨM gói. Không tính toán nghiệp vụ ở đây: số liệu tóm tắt, tiền
// tệ, quy tắc hợp lệ và cả HTML của ô Preview đều do máy chủ trả về.

(function () {
    'use strict';

    const body = document.getElementById('planBody');
    if (!body) return;

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => (v ? new Date(v).toLocaleDateString() : '—'));

    const API = '/api/v1/membership/plans';
    const summaryGrid = document.getElementById('planSummary');
    const matrixBox = document.getElementById('featureMatrix');

    const filters = {
        search: document.getElementById('planSearch'),
        visibility: document.getElementById('planVisibility'),
        billingCycle: document.getElementById('planCycle'),
        sort: document.getElementById('planSort'),
        withArchived: document.getElementById('planWithArchived')
    };

    const editor = document.getElementById('planEditor');
    const editorTitle = document.getElementById('planEditorTitle');
    const editorMessage = document.getElementById('planEditorMessage');
    const previewBox = document.getElementById('planPreview');
    const benefitList = document.getElementById('benefitList');
    const benefitAddRow = document.getElementById('benefitAddRow');
    const featureFields = document.getElementById('planFeatureFields');
    const historyBox = document.getElementById('planHistory');

    const fieldEls = Array.from(editor.querySelectorAll('[data-field]'));

    let currentPlan = null;      // gói đang mở (null = tạo mới)
    let featureCatalog = [];
    let searchTimer = null;
    let previewTimer = null;

    const money = v => `$${Number(v || 0).toFixed(2)}`;

    function notify(kind, message) {
        if (window.AppNotify && window.AppNotify[kind]) window.AppNotify[kind](message);
    }

    async function api(path, options = {}) {
        const res = await fetch(path, {
            headers: { 'Content-Type': 'application/json' },
            ...options
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) {
            throw new Error(data.message || 'Request failed.');
        }
        return data;
    }

    // ------------------------------------------------------------------
    // Bảng + thẻ tóm tắt
    // ------------------------------------------------------------------

    function renderSummary(summary) {
        const format = {
            monthlyRevenue: money
        };
        Object.entries(summary).forEach(([key, value]) => {
            const card = summaryGrid.querySelector(`[data-summary="${key}"] .kpi-card-value`);
            if (card) card.textContent = (format[key] || (v => Number(v).toLocaleString()))(value);
        });
    }

    function statusBadge(plan) {
        if (plan.isArchived) return '<span class="sub-status sub-status-cancelled">Archived</span>';
        const cls = plan.visibility === 'published' ? 'active' : 'pending';
        return `<span class="sub-status sub-status-${cls}">${esc(plan.visibilityLabel)}</span>`;
    }

    function rowHtml(plan) {
        const publishAction = plan.visibility === 'published'
            ? `<button type="button" data-act="unpublish" data-id="${plan.id}">Unpublish</button>`
            : `<button type="button" data-act="publish" data-id="${plan.id}">Publish</button>`;

        const archiveAction = plan.isArchived
            ? `<button type="button" data-act="restore" data-id="${plan.id}">Restore</button>`
            : `<button type="button" data-act="archive" data-id="${plan.id}" class="sub-action-danger">Archive</button>`;

        return `
            <tr data-id="${plan.id}" class="${plan.isArchived ? 'row-archived' : ''}">
                <td>${esc(plan.displayOrder)}</td>
                <td>
                    <strong>${esc(plan.name)}</strong>
                    ${plan.isFeatured ? '<span class="timeline-chip">Featured</span>' : ''}
                    <div class="text-muted text-sm">${esc(plan.slug)}</div>
                </td>
                <td>${esc(plan.billingCycle)}</td>
                <td>${money(plan.price)}</td>
                <td>${esc((plan.currency || '').toUpperCase())}</td>
                <td>${statusBadge(plan)}</td>
                <td>
                    <a href="/admin/membership/subscriptions?planId=${plan.id}"
                       title="View subscribers">${esc(plan.subscribers)}</a>
                </td>
                <td>${money(plan.revenue)}</td>
                <td>${esc(shortDate(plan.updatedAt))}</td>
                <td class="plan-actions">
                    <button type="button" data-act="edit" data-id="${plan.id}">Edit</button>
                    <button type="button" data-act="duplicate" data-id="${plan.id}">Duplicate</button>
                    ${publishAction}
                    ${archiveAction}
                </td>
            </tr>`;
    }

    function filterQuery() {
        const params = new URLSearchParams();
        if (filters.search.value.trim()) params.set('search', filters.search.value.trim());
        if (filters.visibility.value) params.set('visibility', filters.visibility.value);
        if (filters.billingCycle.value) params.set('billingCycle', filters.billingCycle.value);
        if (filters.sort.value) params.set('sort', filters.sort.value);
        if (filters.withArchived.checked) params.set('withArchived', 'true');
        return params.toString();
    }

    async function loadPlans() {
        body.innerHTML = '<tr><td colspan="10" class="text-center text-muted">Loading plans…</td></tr>';
        try {
            const data = await api(`${API}?${filterQuery()}`);
            renderSummary(data.summary);
            body.innerHTML = data.plans.length
                ? data.plans.map(rowHtml).join('')
                : '<tr><td colspan="10" class="text-center text-muted">No plans match these filters.</td></tr>';
        } catch (error) {
            body.innerHTML = `<tr><td colspan="10" class="text-center text-muted">${esc(error.message)}</td></tr>`;
        }
    }

    // ------------------------------------------------------------------
    // Ma trận tính năng (toàn bộ gói)
    // ------------------------------------------------------------------

    function renderMatrix(matrix) {
        if (!matrix.features.length) {
            matrixBox.innerHTML = '<p class="text-muted">No features defined yet.</p>';
            return;
        }

        const groups = {};
        matrix.features.forEach(f => {
            groups[f.group] = groups[f.group] || [];
            groups[f.group].push(f);
        });

        const cell = (plan, feature) => {
            const raw = plan.values[feature.key];
            if (raw === null || raw === undefined) return '<span class="text-muted">—</span>';
            if (feature.valueType === 'boolean') {
                return raw === 'true'
                    ? '<span class="matrix-yes">✓</span>'
                    : '<span class="matrix-no">✕</span>';
            }
            return esc(raw);
        };

        matrixBox.innerHTML = `
            <table class="admin-table matrix-table">
                <thead>
                    <tr>
                        <th>Feature</th>
                        ${matrix.plans.map(p => `<th>${esc(p.name)}</th>`).join('')}
                    </tr>
                </thead>
                <tbody>
                    ${Object.entries(groups).map(([group, features]) => `
                        <tr class="matrix-group">
                            <td colspan="${matrix.plans.length + 1}">${esc(group)}</td>
                        </tr>
                        ${features.map(f => `
                            <tr>
                                <td>${esc(f.label)}</td>
                                ${matrix.plans.map(p => `<td>${cell(p, f)}</td>`).join('')}
                            </tr>`).join('')}
                    `).join('')}
                </tbody>
            </table>`;
    }

    async function loadMatrix() {
        try {
            const data = await api(`${API}/feature-matrix`);
            featureCatalog = data.data.features;
            renderMatrix(data.data);
        } catch (error) {
            matrixBox.innerHTML = `<p class="text-muted">${esc(error.message)}</p>`;
        }
    }

    // ------------------------------------------------------------------
    // Plan Editor
    // ------------------------------------------------------------------

    function readForm() {
        const draft = {};
        fieldEls.forEach(el => {
            draft[el.dataset.field] = el.type === 'checkbox' ? el.checked : el.value;
        });
        if (currentPlan) draft.id = currentPlan.id;
        return draft;
    }

    function writeForm(plan) {
        fieldEls.forEach(el => {
            const key = el.dataset.field;
            const value = plan ? plan[key] : undefined;
            if (el.type === 'checkbox') {
                el.checked = plan ? !!value : (['allowPurchase', 'allowRenewal', 'allowUpgrade', 'allowDowngrade'].includes(key));
            } else if (value === null || value === undefined) {
                el.value = key === 'billingCycle' ? 'monthly' : (key === 'currency' ? 'usd' : '');
            } else {
                el.value = value;
            }
        });
    }

    /** Preview: HTML do máy chủ render bằng partial dùng chung. */
    async function refreshPreview() {
        try {
            const data = await api(`${API}/preview`, {
                method: 'POST',
                body: JSON.stringify(readForm())
            });
            previewBox.innerHTML = data.data.html;
        } catch (_) {
            previewBox.innerHTML = '<p class="text-muted">Preview unavailable.</p>';
        }
    }

    function schedulePreview() {
        clearTimeout(previewTimer);
        previewTimer = setTimeout(refreshPreview, 250);
    }

    function renderBenefits(benefits) {
        if (!currentPlan) {
            benefitList.innerHTML = '<p class="text-muted">Save the plan first to add benefits.</p>';
            benefitAddRow.hidden = true;
            return;
        }
        benefitAddRow.hidden = false;
        benefitList.innerHTML = benefits.length
            ? `<ul class="benefit-list">${benefits.map(b => `
                <li data-benefit="${esc(b.id)}">
                    <span class="benefit-handle">⋮⋮</span>
                    <span class="benefit-title">${esc(b.title)}</span>
                    ${b.isVisible ? '' : '<span class="timeline-chip">Hidden</span>'}
                    <span class="benefit-actions">
                        <button type="button" data-benefit-act="up">↑</button>
                        <button type="button" data-benefit-act="down">↓</button>
                        <button type="button" data-benefit-act="toggle">${b.isVisible ? 'Hide' : 'Show'}</button>
                        <button type="button" data-benefit-act="delete" class="sub-action-danger">Remove</button>
                    </span>
                </li>`).join('')}</ul>`
            : '<p class="text-muted">No benefits yet. The card falls back to the legacy feature list.</p>';
    }

    function renderFeatureFields(plan) {
        if (!currentPlan || !featureCatalog.length) {
            featureFields.innerHTML = '<p class="text-muted">Save the plan first to set features.</p>';
            return;
        }
        const values = plan.featureValues || {};
        featureFields.innerHTML = `
            <div class="admin-filter-grid">
                ${featureCatalog.map(f => {
                    const raw = values[f.key];
                    if (f.valueType === 'boolean') {
                        return `<label class="admin-field admin-field-inline">
                            <input type="checkbox" data-feature="${esc(f.key)}" ${raw === 'true' ? 'checked' : ''}>
                            <span>${esc(f.label)}</span></label>`;
                    }
                    return `<label class="admin-field">
                        <span class="admin-field-label">${esc(f.label)}</span>
                        <input type="${f.valueType === 'number' ? 'number' : 'text'}"
                               data-feature="${esc(f.key)}" value="${raw === null || raw === undefined ? '' : esc(raw)}"></label>`;
                }).join('')}
            </div>
            <button type="button" class="btn-gold-outline mt-24" id="featureSave">Save Feature Access</button>`;

        document.getElementById('featureSave').addEventListener('click', saveFeatures);
    }

    function renderHistory(history) {
        historyBox.innerHTML = history.length
            ? `<table class="admin-table"><thead><tr>
                <th>When</th><th>Field</th><th>From</th><th>To</th><th>By</th>
               </tr></thead><tbody>${history.map(h => `
                <tr>
                    <td>${esc(shortDate(h.changedAt))}</td>
                    <td>${esc(h.field)}</td>
                    <td class="text-muted">${esc(h.oldValue === null ? '—' : h.oldValue)}</td>
                    <td>${esc(h.newValue === null ? '—' : h.newValue)}</td>
                    <td>${esc(h.changedBy)}</td>
                </tr>`).join('')}</tbody></table>`
            : '<p class="text-muted">No changes recorded yet.</p>';
    }

    /**
     * ĐÓNG MODAL - đường đóng DUY NHẤT.
     *
     * Mọi lối thoát (nút Close, bấm ra ngoài lớp phủ, phím ESC) đều gọi đúng
     * hàm này, để không bao giờ có một lối đóng nào quên dọn trạng thái.
     */
    function closeMembershipPlanModal() {
        if (editor.hidden) return;
        editor.hidden = true;
        currentPlan = null;
        editorMessage.textContent = '';
        clearTimeout(previewTimer);
    }

    /**
     * Đưa con trỏ về ô Name SAU KHI modal đã hiện xong.
     *
     * Phải chờ hết một khung hình: lúc vừa gán hidden = false phần tử vẫn còn
     * display:none, mà gọi focus() trên phần tử đang ẩn thì trình duyệt bỏ qua
     * và tiêu điểm rơi lung tung.
     *
     * Chỉ focus Ô CHỮ - không bao giờ focus <select>: focus vào ô chọn rồi
     * người dùng lỡ gõ phím là danh sách chu kỳ bung ra ngay.
     */
    function focusNameField() {
        const nameField = editor.querySelector('[data-field="name"]');
        if (!nameField) return;
        requestAnimationFrame(() => {
            nameField.focus({ preventScroll: true });
            // Đặt con trỏ ở cuối chuỗi thay vì bôi đen toàn bộ, để gõ tiếp
            // không xoá mất tên gói đang có.
            const end = nameField.value.length;
            try { nameField.setSelectionRange(end, end); } catch (_) { /* input không hỗ trợ */ }
        });
    }

    function openEditor(plan) {
        currentPlan = plan;
        editorTitle.textContent = plan ? `Edit ${plan.name}` : 'New Plan';
        editorMessage.textContent = '';
        writeForm(plan);
        renderBenefits(plan ? plan.benefits : []);
        renderFeatureFields(plan || {});
        renderHistory([]);
        editor.hidden = false;
        focusNameField();
        refreshPreview();
    }

    async function openEditorById(id) {
        try {
            const data = await api(`${API}/${id}`);
            openEditor(data.data.plan);
            featureCatalog = data.data.features;
            renderFeatureFields(data.data.plan);
            renderHistory(data.data.history);
        } catch (error) {
            notify('error', error.message);
        }
    }

    async function savePlan() {
        const draft = readForm();
        delete draft.id;
        editorMessage.textContent = 'Saving…';
        try {
            const data = currentPlan
                ? await api(`${API}/${currentPlan.id}`, { method: 'PATCH', body: JSON.stringify(draft) })
                : await api(API, { method: 'POST', body: JSON.stringify(draft) });

            currentPlan = data.data.plan;
            featureCatalog = data.data.features;
            editorTitle.textContent = `Edit ${currentPlan.name}`;
            editorMessage.textContent = 'Saved.';
            renderBenefits(currentPlan.benefits);
            renderFeatureFields(currentPlan);
            renderHistory(data.data.history);
            notify('success', data.message || 'Plan saved.');
            loadPlans();
            loadMatrix();
        } catch (error) {
            editorMessage.textContent = '';
            notify('error', error.message);
        }
    }

    async function saveFeatures() {
        if (!currentPlan) return;
        const values = {};
        featureFields.querySelectorAll('[data-feature]').forEach(el => {
            values[el.dataset.feature] = el.type === 'checkbox' ? el.checked : el.value;
        });
        try {
            const data = await api(`${API}/${currentPlan.id}/features`, {
                method: 'PUT', body: JSON.stringify({ values })
            });
            currentPlan = data.data.plan;
            notify('success', 'Feature access updated.');
            renderHistory(data.data.history);
            loadMatrix();
        } catch (error) {
            notify('error', error.message);
        }
    }

    // ------------------------------------------------------------------
    // Quyền lợi
    // ------------------------------------------------------------------

    async function addBenefit() {
        if (!currentPlan) return;
        const title = document.getElementById('benefitTitle').value.trim();
        if (!title) return notify('error', 'Benefit title is required.');
        try {
            await api(`${API}/${currentPlan.id}/benefits`, {
                method: 'POST',
                body: JSON.stringify({
                    title,
                    description: document.getElementById('benefitDescription').value.trim(),
                    icon: document.getElementById('benefitIcon').value.trim()
                })
            });
            ['benefitTitle', 'benefitDescription', 'benefitIcon'].forEach(id => {
                document.getElementById(id).value = '';
            });
            await openEditorById(currentPlan.id);
            refreshPreview();
            notify('success', 'Benefit added.');
        } catch (error) {
            notify('error', error.message);
        }
    }

    async function benefitAction(benefitId, action) {
        if (!currentPlan) return;
        const list = currentPlan.benefits.map(b => b.id);
        const index = list.indexOf(benefitId);
        try {
            if (action === 'delete') {
                await api(`${API}/${currentPlan.id}/benefits/${benefitId}`, { method: 'DELETE' });
            } else if (action === 'toggle') {
                const benefit = currentPlan.benefits.find(b => b.id === benefitId);
                await api(`${API}/${currentPlan.id}/benefits/${benefitId}`, {
                    method: 'PATCH', body: JSON.stringify({ isVisible: !benefit.isVisible })
                });
            } else {
                const target = action === 'up' ? index - 1 : index + 1;
                if (target < 0 || target >= list.length) return;
                [list[index], list[target]] = [list[target], list[index]];
                await api(`${API}/${currentPlan.id}/benefits/reorder`, {
                    method: 'PATCH', body: JSON.stringify({ order: list })
                });
            }
            await openEditorById(currentPlan.id);
            refreshPreview();
        } catch (error) {
            notify('error', error.message);
        }
    }

    // ------------------------------------------------------------------
    // Hành động trên bảng
    // ------------------------------------------------------------------

    async function rowAction(id, action) {
        const confirmText = {
            archive: 'Archive this plan? It will be hidden everywhere but never deleted.',
            restore: 'Restore this archived plan?',
            duplicate: 'Create a hidden copy of this plan?'
        }[action];

        if (confirmText && window.AppNotify && window.AppNotify.confirm) {
            const ok = await window.AppNotify.confirm(confirmText);
            if (!ok) return;
        }

        const request = {
            duplicate: () => api(`${API}/${id}/duplicate`, { method: 'POST' }),
            archive: () => api(`${API}/${id}/archive`, { method: 'POST' }),
            restore: () => api(`${API}/${id}/restore`, { method: 'POST' }),
            publish: () => api(`${API}/${id}/visibility`, {
                method: 'PATCH', body: JSON.stringify({ visibility: 'published' })
            }),
            unpublish: () => api(`${API}/${id}/visibility`, {
                method: 'PATCH', body: JSON.stringify({ visibility: 'hidden' })
            })
        }[action];

        if (!request) return;

        try {
            const data = await request();
            notify('success', data.message || 'Done.');
            loadPlans();
            loadMatrix();
        } catch (error) {
            notify('error', error.message);
        }
    }

    // ------------------------------------------------------------------
    // Sự kiện
    // ------------------------------------------------------------------

    body.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-act]');
        if (!btn) return;
        const { act, id } = btn.dataset;
        if (act === 'edit') return openEditorById(id);
        return rowAction(id, act);
    });

    benefitList.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-benefit-act]');
        if (!btn) return;
        const item = btn.closest('[data-benefit]');
        benefitAction(item.dataset.benefit, btn.dataset.benefitAct);
    });

    fieldEls.forEach(el => {
        el.addEventListener('input', schedulePreview);
        el.addEventListener('change', schedulePreview);
    });

    document.getElementById('planNew').addEventListener('click', () => openEditor(null));
    document.getElementById('planSave').addEventListener('click', savePlan);
    document.getElementById('benefitAdd').addEventListener('click', addBenefit);
    // ----- Các lối ĐÓNG modal: tất cả dùng chung closeMembershipPlanModal() -----

    // 1. Nút Close.
    document.getElementById('planEditorClose').addEventListener('click', closeMembershipPlanModal);

    // 2. Bấm ra ngoài hộp thoại. Chỉ tính khi đích bấm ĐÚNG là lớp phủ - bấm
    //    bên trong hộp sẽ nổi bọt lên tới đây và làm modal tự đóng oan.
    editor.addEventListener('click', (event) => {
        if (event.target === editor) closeMembershipPlanModal();
    });

    // 3. Phím ESC. Gắn ở document vì tiêu điểm có thể đang nằm ở bất kỳ ô nào
    //    bên trong modal.
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !editor.hidden) {
            event.preventDefault();
            closeMembershipPlanModal();
        }
    });

    filters.search.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(loadPlans, 300);
    });
    ['visibility', 'billingCycle', 'sort', 'withArchived'].forEach(key => {
        filters[key].addEventListener('change', loadPlans);
    });

    loadPlans();
    loadMatrix();
})();
