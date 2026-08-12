// public/js/admin-rules.js
// Admin > Rule Management (Sprint 8, Phần 1).
//
// MỘT script cho cả ba nhóm quy định - nhóm chỉ là giá trị của một ô chọn.
// Quyền admin do authorize('admin') ở tầng route và assertIsAdmin ở tầng service
// quyết định; script này chỉ vẽ và gọi API.

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    const body = document.getElementById('ruleBody');
    if (!body) return;

    const shown = document.getElementById('ruleShown');
    const pagination = document.getElementById('rulePagination');
    const selectAll = document.getElementById('ruleSelectAll');

    const filters = {
        search: document.getElementById('ruleSearch'),
        type: document.getElementById('ruleFilterType'),
        category: document.getElementById('ruleFilterCategory'),
        published: document.getElementById('ruleFilterPublished'),
        dateFrom: document.getElementById('ruleFilterFrom'),
        dateTo: document.getElementById('ruleFilterTo'),
        sort: document.getElementById('ruleFilterSort')
    };
    const resetBtn = document.getElementById('ruleReset');

    const bulkAction = document.getElementById('ruleBulkAction');
    const bulkApply = document.getElementById('ruleBulkApply');
    const selectedCount = document.getElementById('ruleSelectedCount');

    const orderList = document.getElementById('ruleOrderList');
    const orderHint = document.getElementById('ruleOrderHint');
    const orderSave = document.getElementById('ruleOrderSave');

    const editor = document.getElementById('ruleEditor');
    const editorTitle = document.getElementById('ruleEditorTitle');
    const editorId = document.getElementById('ruleEditorId');
    const editorType = document.getElementById('ruleEditorType');
    const editorCategory = document.getElementById('ruleEditorCategory');
    const editorOrder = document.getElementById('ruleEditorOrder');
    const editorTitleInput = document.getElementById('ruleEditorTitleInput');
    const editorContent = document.getElementById('ruleEditorContent');
    const editorPublished = document.getElementById('ruleEditorPublished');
    const editorResult = document.getElementById('ruleEditorResult');
    const editorSave = document.getElementById('ruleEditorSave');
    const editorDelete = document.getElementById('ruleEditorDelete');
    const editorClose = document.getElementById('ruleEditorClose');
    const newBtn = document.getElementById('ruleNewBtn');

    // Danh mục gợi ý theo nhóm - đưa từ server xuống, không giữ bản sao thứ hai.
    let CATEGORIES = {};
    try {
        CATEGORIES = JSON.parse(document.getElementById('ruleCategoryData').textContent) || {};
    } catch (_) { CATEGORIES = {}; }

    const LIMIT = 20;
    let page = 1;
    let searchTimer = null;

    // ---------------------------------------------------------------
    // Truy vấn dùng chung cho bảng VÀ thẻ thống kê
    // ---------------------------------------------------------------
    function filterParams() {
        const params = new URLSearchParams();
        Object.entries(filters).forEach(([key, el]) => {
            const value = (el.value || '').trim();
            if (value) params.set(key, value);
        });
        return params;
    }

    // ---------------------------------------------------------------
    // Ô chọn danh mục phụ thuộc nhóm
    // ---------------------------------------------------------------
    // Danh mục của nhóm này không có nghĩa ở nhóm kia, nên mỗi lần Type đổi thì
    // danh sách phải nạp lại - nếu không, bộ lọc sẽ giữ một giá trị không bao giờ
    // khớp dòng nào và bảng im lặng trả về rỗng.
    function fillCategoryFilter() {
        const type = filters.type.value;
        const current = filters.category.value;
        const list = type ? (CATEGORIES[type] || []) : [];

        filters.category.innerHTML = '<option value="">Any</option>'
            + list.map(c => `<option value="${esc(c.value)}">${esc(c.label)}</option>`).join('');

        // Giữ lại lựa chọn cũ nếu nó vẫn còn hợp lệ ở nhóm mới.
        if (current && list.some(c => c.value === current)) filters.category.value = current;
        else filters.category.value = '';

        filters.category.disabled = !type;
    }

    function fillCategoryDatalist() {
        const list = CATEGORIES[editorType.value] || [];
        document.getElementById('ruleCategoryOptions').innerHTML =
            list.map(c => `<option value="${esc(c.value)}">${esc(c.label)}</option>`).join('');
    }

    // ---------------------------------------------------------------
    // Thống kê
    // ---------------------------------------------------------------
    async function loadSummary() {
        try {
            const res = await fetch('/api/v1/rules/admin/summary');
            const data = await res.json();
            if (!res.ok || !data.success) return;

            const s = data.data;
            document.getElementById('ruleTotal').textContent = s.total;
            document.getElementById('rulePublished').textContent = s.published;
            document.getElementById('ruleDrafts').textContent = s.drafts;
            s.byType.forEach(t => {
                const el = document.getElementById(`ruleCount-${t.value}`);
                // Hiện "đã xuất bản / tổng" để nhìn ra ngay nhóm nào còn nháp.
                if (el) el.textContent = `${t.published}/${t.total}`;
            });
        } catch (_) { /* thẻ giữ nguyên dấu — */ }
    }

    // ---------------------------------------------------------------
    // Bảng
    // ---------------------------------------------------------------
    function rowHtml(item) {
        return `
            <tr data-id="${esc(item.id)}">
                <td><input type="checkbox" class="rule-select" value="${esc(item.id)}" aria-label="Select ${esc(item.title)}"></td>
                <td>${Number(item.displayOrder)}</td>
                <td><span class="rule-type-badge">${esc(item.typeLabel)}</span></td>
                <td>${esc(item.title)}</td>
                <td>${esc(item.categoryLabel)}</td>
                <td><span class="rule-status rule-status-${item.published ? 'published' : 'draft'}">${esc(item.statusLabel)}</span></td>
                <td>${esc(shortDate(item.updatedAt))}</td>
                <td>${esc(item.updatedBy || '—')}</td>
                <td>
                    <button type="button" class="btn-gold-outline" data-act="edit" data-id="${esc(item.id)}">Edit</button>
                    <button type="button" class="btn-gold-outline" data-act="toggle" data-id="${esc(item.id)}"
                            data-published="${item.published ? '1' : '0'}">
                        ${item.published ? 'Unpublish' : 'Publish'}
                    </button>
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

    async function loadList() {
        body.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Loading rules…</td></tr>';
        try {
            const params = filterParams();
            params.set('page', String(page));
            params.set('limit', String(LIMIT));

            const res = await fetch(`/api/v1/rules/admin?${params.toString()}`);
            const data = await res.json();

            if (!res.ok || !data.success) {
                body.innerHTML = `<tr><td colspan="9" class="text-center text-muted">${esc(data.message || 'Could not load rules')}</td></tr>`;
                pagination.innerHTML = '';
                return;
            }

            shown.textContent = `${data.rows.length} of ${data.count}`;
            body.innerHTML = data.rows.length
                ? data.rows.map(rowHtml).join('')
                : '<tr><td colspan="9" class="text-center text-muted">Nothing matches these filters</td></tr>';
            renderPagination(data.count);
            syncSelection();
            renderOrderPanel(data.rows);
        } catch (_) {
            body.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Could not load rules</td></tr>';
            pagination.innerHTML = '';
        }
    }

    function reload() {
        loadList();
        loadSummary();
    }

    // ---------------------------------------------------------------
    // Sắp xếp thứ tự hiển thị
    // ---------------------------------------------------------------
    // display_order chỉ có nghĩa TRONG một nhóm, nên chỉ cho kéo thả khi admin đã
    // chọn đúng một Rule Type. Kéo thả trên danh sách trộn cả ba nhóm sẽ sinh ra
    // một thứ tự không dùng được ở đâu cả.
    let orderDirty = false;

    function renderOrderPanel(rows) {
        const type = filters.type.value;

        if (!type) {
            orderList.innerHTML = '';
            orderHint.textContent = 'Choose a single Rule Type above to reorder its rules by dragging.';
            orderSave.disabled = true;
            return;
        }

        orderHint.textContent = 'Drag to reorder, then save. Order applies within '
            + 'this rule type only.';

        // Sắp theo display_order để bảng kéo thả luôn khởi đầu từ thứ tự thật,
        // kể cả khi bảng phía trên đang sắp theo tiêu chí khác.
        const ordered = rows.slice().sort((a, b) => a.displayOrder - b.displayOrder);

        orderList.innerHTML = ordered.map(r => `
            <li class="rule-order-item" draggable="true" data-id="${esc(r.id)}">
                <span class="rule-order-handle"><i class="fa-solid fa-grip-vertical"></i></span>
                <span class="rule-order-title">${esc(r.title)}</span>
                <span class="rule-order-badge">${esc(r.categoryLabel)}</span>
                <span class="rule-order-badge">${r.published ? 'Published' : 'Draft'}</span>
            </li>`).join('');

        orderDirty = false;
        orderSave.disabled = true;
    }

    let dragged = null;

    orderList.addEventListener('dragstart', (event) => {
        const item = event.target.closest('.rule-order-item');
        if (!item) return;
        dragged = item;
        item.classList.add('is-dragging');
        event.dataTransfer.effectAllowed = 'move';
    });

    orderList.addEventListener('dragend', () => {
        if (dragged) dragged.classList.remove('is-dragging');
        orderList.querySelectorAll('.is-over').forEach(el => el.classList.remove('is-over'));
        dragged = null;
    });

    orderList.addEventListener('dragover', (event) => {
        event.preventDefault();
        const item = event.target.closest('.rule-order-item');
        if (!item || item === dragged) return;

        orderList.querySelectorAll('.is-over').forEach(el => el.classList.remove('is-over'));
        item.classList.add('is-over');

        // Thả vào nửa trên thì chèn TRƯỚC, nửa dưới thì chèn SAU - nếu không,
        // kéo xuống cuối danh sách sẽ không bao giờ đặt được vào vị trí cuối.
        const rect = item.getBoundingClientRect();
        const after = (event.clientY - rect.top) > rect.height / 2;
        orderList.insertBefore(dragged, after ? item.nextSibling : item);
    });

    orderList.addEventListener('drop', (event) => {
        event.preventDefault();
        orderList.querySelectorAll('.is-over').forEach(el => el.classList.remove('is-over'));
        orderDirty = true;
        orderSave.disabled = false;
    });

    orderSave.addEventListener('click', async () => {
        if (!orderDirty) return;
        const ids = Array.from(orderList.querySelectorAll('.rule-order-item')).map(el => el.dataset.id);
        if (!ids.length) return;

        orderSave.disabled = true;
        try {
            const res = await fetch('/api/v1/rules/reorder', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids })
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                window.alert(data.message || 'The order could not be saved.');
                orderSave.disabled = false;
                return;
            }
            orderDirty = false;
            reload();
        } catch (_) {
            window.alert('The order could not be saved.');
            orderSave.disabled = false;
        }
    });

    // ---------------------------------------------------------------
    // Chọn dòng + thao tác hàng loạt
    // ---------------------------------------------------------------
    function selectedIds() {
        return Array.from(body.querySelectorAll('.rule-select:checked')).map(el => el.value);
    }

    function syncSelection() {
        const ids = selectedIds();
        bulkApply.disabled = ids.length === 0;
        selectedCount.textContent = ids.length
            ? `${ids.length} row${ids.length > 1 ? 's' : ''} selected`
            : 'No rows selected';
        const all = body.querySelectorAll('.rule-select');
        selectAll.checked = all.length > 0 && ids.length === all.length;
    }

    selectAll.addEventListener('change', () => {
        body.querySelectorAll('.rule-select').forEach(el => { el.checked = selectAll.checked; });
        syncSelection();
    });

    body.addEventListener('change', (event) => {
        if (event.target.classList.contains('rule-select')) syncSelection();
    });

    bulkApply.addEventListener('click', async () => {
        const ids = selectedIds();
        if (!ids.length) return;

        const action = bulkAction.value;
        const label = { publish: 'publish', unpublish: 'unpublish', delete: 'delete' }[action];
        if (!window.confirm(`Are you sure you want to ${label} ${ids.length} rule${ids.length > 1 ? 's' : ''}?`)) return;

        bulkApply.disabled = true;
        try {
            const res = await fetch('/api/v1/rules/bulk', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids, action })
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                window.alert(data.message || 'The bulk action could not be applied.');
                return;
            }
            selectAll.checked = false;
            reload();
        } catch (_) {
            window.alert('The bulk action could not be applied.');
        } finally {
            syncSelection();
        }
    });

    // ---------------------------------------------------------------
    // Soạn thảo
    // ---------------------------------------------------------------
    function showResult(message, isError) {
        editorResult.textContent = message;
        editorResult.className = `form-feedback ${isError ? 'is-error' : 'is-success'}`;
    }

    function openEditor(rule) {
        editor.hidden = false;
        showResult('', false);

        if (rule) {
            editorTitle.textContent = 'Edit Rule';
            editorId.value = rule.id;
            editorType.value = rule.type;
            editorCategory.value = rule.category;
            editorOrder.value = rule.displayOrder;
            editorTitleInput.value = rule.title;
            editorContent.value = rule.content;
            editorPublished.checked = !!rule.published;
            editorDelete.hidden = false;
        } else {
            editorTitle.textContent = 'New Rule';
            editorId.value = '';
            // Mở sẵn nhóm đang lọc: admin gần như luôn tạo mục cho nhóm họ đang xem.
            editorType.value = filters.type.value || editorType.options[0].value;
            editorCategory.value = '';
            editorOrder.value = '';
            editorTitleInput.value = '';
            editorContent.value = '';
            editorPublished.checked = false;
            editorDelete.hidden = true;
        }

        fillCategoryDatalist();
        editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    newBtn.addEventListener('click', () => openEditor(null));
    editorClose.addEventListener('click', () => { editor.hidden = true; });
    editorType.addEventListener('change', fillCategoryDatalist);

    editorSave.addEventListener('click', async () => {
        const id = editorId.value;

        const payload = {
            type: editorType.value,
            category: editorCategory.value.trim() || undefined,
            title: editorTitleInput.value.trim(),
            content: editorContent.value.trim(),
            published: editorPublished.checked
        };
        // Để trống Display Order nghĩa là "tự đặt xuống cuối" - gửi chuỗi rỗng sẽ
        // bị validator từ chối, nên bỏ hẳn khoá.
        if (editorOrder.value !== '') payload.displayOrder = Number(editorOrder.value);

        editorSave.disabled = true;
        try {
            const res = await fetch(id ? `/api/v1/rules/${encodeURIComponent(id)}` : '/api/v1/rules', {
                method: id ? 'PATCH' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                showResult(data.message || 'The rule could not be saved.', true);
                return;
            }
            showResult(data.message || 'Rule saved.', false);
            editorId.value = data.data.id;
            editorDelete.hidden = false;
            editorTitle.textContent = 'Edit Rule';
            reload();
        } catch (_) {
            showResult('The rule could not be saved.', true);
        } finally {
            editorSave.disabled = false;
        }
    });

    editorDelete.addEventListener('click', async () => {
        const id = editorId.value;
        if (!id || editorDelete.disabled) return;
        editorDelete.disabled = true;
        const confirmed = await window.LifecycleUI.confirmAction({
            title: 'Delete this rule?',
            lead: 'This rule will be moved to Trash and removed from the public page.',
            detail: 'It is not permanently deleted immediately - it can still be restored afterwards.',
            confirmLabel: 'Delete rule',
            danger: true
        });
        if (!confirmed) { editorDelete.disabled = false; return; }
        try {
            const res = await fetch(`/api/v1/rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok || !data.success) {
                showResult(data.message || 'The rule could not be deleted.', true);
                return;
            }
            editor.hidden = true;
            reload();
        } catch (_) {
            showResult('The rule could not be deleted.', true);
        } finally {
            editorDelete.disabled = false;
        }
    });

    // ---------------------------------------------------------------
    // Hành động trên bảng
    // ---------------------------------------------------------------
    body.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-act]');
        if (!button) return;

        const id = button.dataset.id;
        button.disabled = true;

        try {
            if (button.dataset.act === 'edit') {
                const res = await fetch(`/api/v1/rules/${encodeURIComponent(id)}`);
                const data = await res.json();
                if (!res.ok || !data.success) {
                    window.alert(data.message || 'Could not load this rule.');
                    return;
                }
                openEditor(data.data);
                return;
            }

            if (button.dataset.act === 'toggle') {
                const publish = button.dataset.published !== '1';
                const res = await fetch(`/api/v1/rules/${encodeURIComponent(id)}/published`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ published: publish })
                });
                const data = await res.json();
                if (!res.ok || !data.success) {
                    window.alert(data.message || 'The rule could not be updated.');
                    return;
                }
                reload();
            }
        } finally {
            button.disabled = false;
        }
    });

    // ---------------------------------------------------------------
    // Bộ lọc
    // ---------------------------------------------------------------
    pagination.addEventListener('click', (event) => {
        const button = event.target.closest('[data-page]');
        if (!button) return;
        page = parseInt(button.dataset.page, 10) || 1;
        loadList();
    });

    filters.search.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { page = 1; reload(); }, 300);
    });

    filters.type.addEventListener('change', () => {
        fillCategoryFilter();
        page = 1;
        reload();
    });

    Object.entries(filters)
        .filter(([key]) => key !== 'search' && key !== 'type')
        .forEach(([, el]) => el.addEventListener('change', () => { page = 1; reload(); }));

    resetBtn.addEventListener('click', () => {
        Object.values(filters).forEach(el => { el.value = ''; });
        filters.sort.value = 'order';
        fillCategoryFilter();
        page = 1;
        reload();
    });

    fillCategoryFilter();
    reload();
})();
