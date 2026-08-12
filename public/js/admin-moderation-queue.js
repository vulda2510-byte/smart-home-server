// public/js/admin-moderation-queue.js
// Admin > Moderation Queue / Trash Center (Epic 1, Sprint C Phần 4).
//
// MỘT trang cho MỌI hàng đợi. Không có nhánh nào theo tên module trong tệp này;
// mọi khác biệt giữa các module đến từ chính DTO (module.label, permissions,
// module.apiBase).
//
// SỐ LỜI GỌI API:
//   mở trang        -> 3 (hợp đồng lọc, danh mục module, danh sách)
//   đổi lọc/trang   -> 1 (chỉ danh sách; siêu dữ liệu đã nạp một lần, giữ luôn)
//   một thao tác    -> 1 (thao tác) + 1 (nạp lại danh sách để lấy trạng thái thật)
//
// TRANG KHÔNG TỰ TÍNH GÌ CẢ: không tính số trang, không tự suy quyền, không tự
// đổi trạng thái vòng đời sau khi thao tác thành công. Sau mỗi lần ghi, danh
// sách được nạp lại và câu trả lời của backend là câu trả lời cuối cùng.

(function () {
    'use strict';

    const UI = window.ModerationUI;
    const esc = UI.esc;

    const root = document.querySelector('.mod-viewport');
    if (!root || !document.getElementById('mqBody')) return;

    const API = '/api/v1/admin/moderation';

    // Hàng đợi được ghim (Trash Center) thì không cho đổi hàng đợi trên trang.
    const PINNED = root.dataset.pinned === '1';
    const el = id => document.getElementById(id);

    const dom = {
        title: el('mqTitle'), subtitle: el('mqSubtitle'),
        notice: el('mqNotice'), status: el('mqStatus'),
        body: el('mqBody'), count: el('mqCount'), resultsTitle: el('mqResultsTitle'),
        pagination: el('mqPagination'), tableWrap: el('mqTableWrap'),
        form: el('mqFilters'), reset: el('mqReset'), refresh: el('mqRefresh'),
        queue: el('mqQueue'), queueField: el('mqQueueField'),
        module: el('mqModule'), state: el('mqState'),
        sort: el('mqSort'), order: el('mqOrder'),
        from: el('mqFrom'), to: el('mqTo'),
        search: el('mqSearch'), searchHint: el('mqSearchHint'),
        selectAll: el('mqSelectAll'), bulkBar: el('mqBulkBar'),
        bulkCount: el('mqBulkCount'), bulkActions: el('mqBulkActions'),
        bulkClear: el('mqBulkClear'), bulkResult: el('mqBulkResult')
    };

    // Siêu dữ liệu nạp MỘT lần rồi giữ - nó không đổi giữa các lần lọc.
    let contract = null;
    let modules = null;
    let inFlight = false;
    let actionBusy = false;
    let currentQueue = root.dataset.queue || 'trash';
    let page = 1;

    /**
     * Lựa chọn hàng loạt (Sprint C Phần 5).
     *
     * `selected` giữ khoá 'entityType:entityId' của các mục ĐANG hiển thị mà
     * người dùng đã tích. Lựa chọn KHÔNG theo người dùng qua các trang: xem chú
     * thích ở syncSelectAll về phạm vi của "chọn tất cả".
     */
    const selected = new Set();
    let bulkBusy = false;
    const itemKey = item => `${item.entityType}:${item.id}`;

    // ---------------------------------------------------------------
    // Dựng bộ lọc TỪ DỮ LIỆU BACKEND
    // ---------------------------------------------------------------

    function fillSelect(select, options, selected) {
        select.innerHTML = options.map(o => {
            const attrs = [`value="${esc(o.value)}"`];
            if (o.disabled) attrs.push('disabled');
            if (o.value === selected) attrs.push('selected');
            if (o.title) attrs.push(`title="${esc(o.title)}"`);
            return `<option ${attrs.join(' ')}>${esc(o.label)}</option>`;
        }).join('');
    }

    function buildFilterControls() {
        // --- Hàng đợi ---
        fillSelect(dom.queue, contract.queues.map(q => ({ value: q.key, label: q.label })),
            currentQueue);
        if (PINNED) dom.queueField.hidden = true;

        // --- Module: nhãn lấy từ Module DTO, không tự dịch entity_type ---
        fillSelect(dom.module,
            [{ value: '', label: 'All modules' }]
                .concat(modules.map(m => ({ value: m.name, label: m.displayName }))), '');

        // --- Trạng thái vòng đời: từ vựng đã đóng băng của backend ---
        fillSelect(dom.state,
            [{ value: '', label: 'Any state' }]
                .concat(contract.lifecycleStates.map(s => ({ value: s, label: UI.humanise(s) }))), '');

        /**
         * --- Sắp xếp ---
         * Trường backend báo `supported: false` vẫn HIỆN trong danh sách nhưng
         * bị khoá, kèm lý do của server làm tooltip. Bỏ hẳn chúng đi sẽ giấu
         * mất một phần hợp đồng; để bấm được sẽ dẫn tới lỗi 400 vô nghĩa.
         */
        fillSelect(dom.sort, contract.sort.fields.map(f => ({
            value: f.field,
            label: f.supported ? f.label : `${f.label} (not available)`,
            disabled: !f.supported,
            title: f.reason || ''
        })), contract.sort.default.field);

        fillSelect(dom.order, contract.sort.directions.map(d => ({
            value: d, label: d === 'desc' ? 'Newest first' : 'Oldest first'
        })), contract.sort.default.direction);

        // --- Tìm kiếm ---
        const search = contract.filters.find(f => f.field === 'search');
        if (search && search.supported) {
            dom.search.disabled = false;
            dom.searchHint.textContent = '';
        } else {
            dom.search.disabled = true;
            dom.search.placeholder = 'Not available yet';
            dom.searchHint.textContent = (search && search.reason) || 'Search is not supported yet.';
        }
    }

    // ---------------------------------------------------------------
    // Query string gửi lên - đúng tên tham số của hợp đồng bộ lọc
    // ---------------------------------------------------------------
    function buildQuery() {
        const params = new URLSearchParams();
        params.set('page', String(page));
        params.set('limit', '20');
        if (dom.module.value) params.set('entity_type', dom.module.value);
        if (dom.state.value) params.set('lifecycle_state', dom.state.value);
        if (dom.sort.value) params.set('sort', dom.sort.value);
        if (dom.order.value) params.set('order', dom.order.value);
        if (dom.from.value) params.set('from', new Date(dom.from.value).toISOString());
        if (dom.to.value) params.set('to', new Date(dom.to.value + 'T23:59:59').toISOString());
        // `search` chỉ gửi khi backend báo là hỗ trợ - xem buildFilterControls.
        if (!dom.search.disabled && dom.search.value.trim()) {
            params.set('search', dom.search.value.trim());
        }
        return params.toString();
    }

    // ---------------------------------------------------------------
    // Một dòng kết quả - CÙNG bộ vẽ cho cả 11 module
    // ---------------------------------------------------------------
    function actionButtons(item, index) {
        const actions = UI.actionsFor(item);
        if (!actions.length) {
            return '<span class="mod-chip mod-chip-muted">No actions</span>';
        }
        return actions.map(a => {
            const r = a.resolved;
            const label = `${a.label} ${item.title || item.id}`;
            if (!r.callable) {
                return `<button type="button" class="mod-act" disabled
                        title="${esc(r.reason || '')}" aria-label="${esc(label)} (unavailable)">
                        ${esc(a.label)}</button>`;
            }
            return `<button type="button" class="mod-act${a.danger ? ' mod-act-danger' : ''}"
                    data-act="${esc(a.key)}" data-index="${index}"
                    aria-label="${esc(label)}">${esc(a.label)}</button>`;
        }).join('');
    }

    function rowHtml(item, index) {
        const detailHref = `/admin/moderation/items/${encodeURIComponent(item.entityType)}/${encodeURIComponent(item.id)}`;
        const title = item.missing ? 'No longer available' : (item.title || '(untitled)');
        const owner = (item.owner && item.owner.id)
            ? `<span class="mod-owner-id">${esc(item.owner.id)}</span>`
            : '<span class="mod-muted">—</span>';
        const deleted = item.deletedAt
            ? `<span class="mod-sub">Deleted ${esc(UI.stamp(item.deletedAt))}</span>` : '';

        const key = itemKey(item);
        const rowId = `mqRow${index}`;

        return `<tr${item.missing ? ' class="is-missing"' : ''} data-key="${esc(key)}">
            <td class="mod-cell-select">
                <input type="checkbox" class="mod-row-select" data-index="${index}"
                       id="mqSel${index}" ${selected.has(key) ? 'checked' : ''}
                       aria-labelledby="${rowId}">
            </td>
            <th scope="row" class="mod-cell-item" id="${rowId}">
                <a class="mod-item-link" href="${detailHref}">${esc(title)}</a>
                ${item.subtitle ? `<span class="mod-sub">${esc(item.subtitle)}</span>` : ''}
                ${deleted}
            </th>
            <td>${esc(item.module.label)}</td>
            <td>${UI.stateBadge(item.lifecycleState)}</td>
            <td>${item.publicationState
                ? UI.chip(UI.humanise(item.publicationState))
                : '<span class="mod-muted">—</span>'}</td>
            <td class="mod-cell-owner" title="${esc((item.owner && item.owner.id) || '')}">${owner}</td>
            <td class="mod-cell-event">
                <strong>${esc(item.event.label)}</strong>
                <span class="mod-sub">${esc(UI.stamp(item.event.occurredAt))}</span>
                ${item.eventCategory && item.eventCategory !== 'transition'
                    ? UI.chip(UI.humanise(item.eventCategory), 'mod-chip-warn') : ''}
                ${item.actor && item.actor.role ? UI.chip('by ' + item.actor.role) : ''}
            </td>
            <td class="mod-cell-actions">${actionButtons(item, index)}</td>
        </tr>`;
    }

    // ---------------------------------------------------------------
    // Phân trang - vẽ nguyên vẹn Pagination DTO
    // ---------------------------------------------------------------
    function renderPagination(p) {
        if (!p || !p.total) { dom.pagination.innerHTML = ''; return; }

        dom.pagination.innerHTML = `
            <button type="button" class="admin-page-btn" data-page="${p.page - 1}"
                    ${p.hasPrevious ? '' : 'disabled'} aria-label="Previous page">Previous</button>
            <span class="mod-page-info">
                Page ${p.page} of ${p.pages} · ${UI.num(p.total)} item${p.total === 1 ? '' : 's'}
            </span>
            <button type="button" class="admin-page-btn" data-page="${p.page + 1}"
                    ${p.hasNext ? '' : 'disabled'} aria-label="Next page">Next</button>`;
    }

    // ---------------------------------------------------------------
    // Vẽ toàn bộ kết quả
    // ---------------------------------------------------------------
    let items = [];

    function render(dto) {
        items = dto.items || [];

        dom.resultsTitle.textContent = dto.queue.label;
        dom.count.textContent = `${UI.num(dto.count)} item${dto.count === 1 ? '' : 's'} matching`;
        if (!PINNED) {
            dom.title.textContent = dto.queue.label;
        }

        if (!items.length) {
            // Không kết quả KHÔNG phải lỗi. Câu chữ nói rõ đây là kết quả của bộ
            // lọc đang đặt, để người dùng biết chỗ cần sửa.
            const filtered = dom.module.value || dom.state.value || dom.from.value || dom.to.value;
            dom.tableWrap.hidden = true;
            dom.pagination.innerHTML = '';
            dom.status.className = 'mod-status';
            dom.status.innerHTML = filtered
                ? UI.emptyState('🔍', 'No items match these filters',
                    'Clear or widen the filters to see more.')
                : UI.emptyState('🗑️', `${dto.queue.label} is empty`,
                    'Nothing is waiting here right now.');
            renderBulkBar();
            syncSelectAll();
            return;
        }

        dom.status.innerHTML = '';
        dom.status.className = 'mod-status';
        dom.tableWrap.hidden = false;
        dom.body.innerHTML = items.map(rowHtml).join('');
        renderPagination(dto.pagination);
        renderBulkBar();
        syncSelectAll();
    }

    // ---------------------------------------------------------------
    // Nạp danh sách
    // ---------------------------------------------------------------
    function showLoading() {
        dom.status.className = 'mod-status is-loading';
        dom.status.textContent = 'Loading queue…';
        dom.tableWrap.hidden = false;
        // Khung xương giữ đúng chỗ của bảng trong lúc chờ, nên trang không giật.
        dom.body.innerHTML = Array.from({ length: 8 })
            .map(() => '<tr class="mod-skeleton-row"><td colspan="7"></td></tr>').join('');
        dom.pagination.innerHTML = '';
    }

    function showError(status, body) {
        const info = UI.describeError(status, body);
        dom.tableWrap.hidden = true;
        dom.pagination.innerHTML = '';
        dom.status.className = 'mod-status is-error';
        dom.status.innerHTML = `
            <div class="mod-error">
                <p class="mod-error-title">${esc(info.title)}</p>
                <p class="mod-error-text">${esc(info.text)}</p>
                <button type="button" id="mqRetry" class="btn-gold-solid">Try again</button>
            </div>`;
        const retry = el('mqRetry');
        if (retry) { retry.addEventListener('click', () => load()); retry.focus(); }
    }

    async function load() {
        if (inFlight) return;
        inFlight = true;
        dom.refresh.disabled = true;
        // Lựa chọn CHỈ có nghĩa với dữ liệu đang hiển thị. Giữ nó qua một lần
        // nạp lại là cách để người dùng bấm Purge lên thứ họ không còn nhìn thấy.
        selected.clear();
        showLoading();

        const res = await UI.request(`${API}/queues/${encodeURIComponent(currentQueue)}?${buildQuery()}`);

        inFlight = false;
        dom.refresh.disabled = false;

        if (!res.ok) { showError(res.status, res.body); return; }
        render(res.body);
    }

    // ---------------------------------------------------------------
    // Thao tác: khôi phục / lưu trữ / xoá vĩnh viễn
    //
    // Sau khi backend trả lời, danh sách LUÔN được nạp lại. Trang không tự sửa
    // trạng thái trong JavaScript rồi coi như đã xong - nếu adapter âm thầm từ
    // chối một phần, giao diện sẽ hiển thị một sự thật không tồn tại.
    // ---------------------------------------------------------------
    async function runAction(item, actionKey, button) {
        if (actionBusy) return;

        const action = UI.ACTIONS[actionKey];
        const resolved = UI.resolveAction(item, actionKey);
        if (!resolved.callable) return;

        if (action.confirm) {
            const okToRun = await UI.confirmAction({
                title: action.confirm.title,
                lead: action.confirm.lead,
                detail: `${item.module.label} · ${item.title || item.id}`,
                confirmLabel: action.confirm.confirmLabel,
                danger: action.danger
            });
            // Chưa xác nhận thì KHÔNG có lời gọi API nào được phát đi.
            if (!okToRun) return;
        }

        actionBusy = true;
        button.disabled = true;
        UI.notice(dom.notice, 'info', `${action.label} in progress…`);

        const res = await UI.request(resolved.url, { method: resolved.method });

        actionBusy = false;

        if (!res.ok) {
            const info = UI.describeError(res.status, res.body);
            UI.notice(dom.notice, 'error', `${info.title}: ${info.text}`);
            // Vẫn nạp lại: 404/409 nghĩa là ảnh chụp trên màn hình đã cũ.
            await load();
            return;
        }

        UI.notice(dom.notice, 'success',
            `${action.label} completed for ${item.title || item.id}.`);
        await load();
    }

    // ---------------------------------------------------------------
    // LỰA CHỌN VÀ THAO TÁC HÀNG LOẠT (Sprint C Phần 5)
    //
    // PHẠM VI LỰA CHỌN: chỉ các mục ĐANG HIỂN THỊ trên trang này. "Select all"
    // KHÔNG có nghĩa là "mọi bản ghi trong cơ sở dữ liệu" - backend không có
    // đường chọn toàn cục, và im lặng hiểu rộng ra như thế là cách nhanh nhất
    // để ai đó xoá vĩnh viễn nhiều hơn họ định. Lựa chọn bị xoá sạch mỗi lần
    // nạp lại dữ liệu, nên nó không bao giờ trỏ tới thứ không còn trên màn hình.
    // ---------------------------------------------------------------

    /** Module nào thực thi được hành động nào - do backend công bố ở /contract. */
    function bulkModule(entityType) {
        const modules = (contract.bulk && contract.bulk.modules) || [];
        return modules.find(m => m.entityType === entityType) || null;
    }

    /**
     * Các mục đang chọn mà hành động này áp dụng được.
     * Điều kiện là CẢ HAI: người xem được phép (Permission DTO), và module có
     * đường thực thi cho một mục. Backend vẫn kiểm tra lại toàn bộ.
     */
    function eligibleFor(actionKey) {
        const action = (contract.bulk.actions || []).find(a => a.key === actionKey);
        if (!action) return [];
        return items.filter(item => {
            if (!selected.has(itemKey(item))) return false;
            const mod = bulkModule(item.entityType);
            if (!mod || !mod.actions.includes(actionKey)) return false;
            return !!(item.permissions && item.permissions[action.permission]);
        });
    }

    function renderBulkBar() {
        const count = items.filter(i => selected.has(itemKey(i))).length;

        dom.bulkBar.hidden = count === 0;
        if (!count) { dom.bulkActions.innerHTML = ''; return; }

        dom.bulkCount.textContent =
            count + ' of ' + items.length + ' item' + (items.length === 1 ? '' : 's')
            + ' on this page selected';

        dom.bulkActions.innerHTML = (contract.bulk.actions || []).map(action => {
            const n = eligibleFor(action.key).length;
            const cls = 'mod-act' + (action.danger ? ' mod-act-danger' : '');
            const label = n
                ? action.label + ' ' + n + ' item' + (n === 1 ? '' : 's')
                : action.label + ' (no eligible items selected)';
            return '<button type="button" class="' + cls + '" data-bulk="' + esc(action.key) + '"'
                + (n ? '' : ' disabled') + ' aria-label="' + esc(label) + '">'
                + esc(action.label) + ' <span class="mod-bulk-n">' + n + '</span></button>';
        }).join('');
    }

    /** Ô "chọn tất cả" phản ánh đúng trang hiện tại, kể cả trạng thái nửa chừng. */
    function syncSelectAll() {
        const count = items.filter(i => selected.has(itemKey(i))).length;
        dom.selectAll.checked = count > 0 && count === items.length;
        dom.selectAll.indeterminate = count > 0 && count < items.length;
        dom.selectAll.disabled = items.length === 0;
    }

    function clearSelection() {
        selected.clear();
        dom.body.querySelectorAll('.mod-row-select').forEach(c => { c.checked = false; });
        renderBulkBar();
        syncSelectAll();
    }

    /** Bảng kết quả từng mục, dựng NGUYÊN VẸN từ Bulk Result DTO. */
    function renderBulkResult(dto) {
        const rows = dto.results.map(r => {
            const state = (r.previousState || r.lifecycleState)
                ? (r.previousState ? UI.humanise(r.previousState) : '—')
                  + ' → ' + (r.lifecycleState ? UI.humanise(r.lifecycleState) : '—')
                : '—';
            // Biểu tượng ĐI KÈM chữ: kết quả không bao giờ chỉ phân biệt bằng màu.
            const icon = r.outcome === 'succeeded' ? '✓' : (r.outcome === 'skipped' ? '–' : '⚠');
            return '<tr class="mod-br-' + esc(r.outcome) + '">'
                + '<td><span aria-hidden="true">' + icon + '</span> ' + esc(UI.humanise(r.outcome)) + '</td>'
                + '<td>' + esc(r.entityType) + '</td>'
                + '<td class="mod-br-id">' + esc(r.entityId) + '</td>'
                + '<td>' + esc(state) + '</td>'
                + '<td>' + esc(r.message || '') + '</td></tr>';
        }).join('');

        const tone = dto.failed ? 'is-error' : 'is-success';
        dom.bulkResult.className = 'mod-bulk-result ' + tone;
        dom.bulkResult.innerHTML =
            '<div class="mod-br-head">'
            + '<strong>' + esc(UI.humanise(dto.action)) + ':</strong> '
            + dto.succeeded + ' succeeded, ' + dto.failed + ' failed, '
            + dto.skipped + ' skipped of ' + dto.processed + ' requested.'
            + '<span class="mod-br-batch">batch ' + esc(dto.batchId || '—') + '</span>'
            + '<button type="button" class="mod-bulk-clear" id="mqBulkResultClose">Dismiss</button>'
            + '</div>'
            + '<div class="mod-table-scroll"><table class="admin-table mod-table mod-br-table">'
            + '<caption class="mod-sr-only">Per-item result for the bulk operation.</caption>'
            + '<thead><tr><th scope="col">Outcome</th><th scope="col">Module</th>'
            + '<th scope="col">Identifier</th><th scope="col">State</th>'
            + '<th scope="col">Detail</th></tr></thead>'
            + '<tbody>' + rows + '</tbody></table></div>';

        const close = el('mqBulkResultClose');
        if (close) {
            close.addEventListener('click', () => {
                dom.bulkResult.className = 'mod-bulk-result';
                dom.bulkResult.innerHTML = '';
            });
        }
    }

    /**
     * MỘT yêu cầu HTTP cho cả lô.
     *
     * Trình duyệt gửi lên danh sách id, KHÔNG gửi trạng thái: máy chủ đọc lại
     * trạng thái hiện tại của từng mục rồi mới quyết định. Ảnh chụp trên màn
     * hình có thể đã cũ, và tin nó là cách tạo ra kết quả sai.
     */
    async function runBulkAction(actionKey, button) {
        if (bulkBusy) return;

        const action = (contract.bulk.actions || []).find(a => a.key === actionKey);
        const targets = eligibleFor(actionKey);
        if (!action || !targets.length) return;

        if (action.danger) {
            const preview = targets.slice(0, 6)
                .map(t => t.module.label + ' · ' + (t.title || t.id)).join('\n');
            const okToRun = await UI.confirmAction({
                title: 'Permanently delete ' + targets.length + ' item'
                    + (targets.length === 1 ? '' : 's') + '?',
                lead: 'This removes the rows from the database. It cannot be undone and no '
                    + 'restore is possible afterwards.',
                detail: preview + (targets.length > 6
                    ? '\n…and ' + (targets.length - 6) + ' more' : ''),
                confirmLabel: 'Purge ' + targets.length + ' permanently',
                danger: true
            });
            // Chưa xác nhận thì KHÔNG có lời gọi API nào được phát đi.
            if (!okToRun) return;
        }

        bulkBusy = true;
        // Khoá cả thanh công cụ trong lúc chạy: chống bấm hai lần.
        dom.bulkActions.querySelectorAll('button').forEach(b => { b.disabled = true; });
        if (button) button.classList.add('is-busy');
        UI.notice(dom.notice, 'info',
            action.label + ' in progress for ' + targets.length + ' item(s)…');

        const res = await UI.request(API + '/bulk', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: actionKey,
                items: targets.map(t => ({ entityType: t.entityType, entityId: t.id }))
            })
        });

        bulkBusy = false;

        if (!res.ok) {
            // Lỗi CỦA CẢ YÊU CẦU (401/403/400). Kết quả từng mục thì không rơi
            // vào đây - lô đã chạy vẫn trả 200 kèm chi tiết.
            const info = UI.describeError(res.status, res.body);
            UI.notice(dom.notice, 'error', info.title + ': ' + info.text);
            await load();
            return;
        }

        const dto = res.body;
        UI.notice(dom.notice, dto.failed ? 'error' : 'success',
            action.label + ': ' + dto.succeeded + ' succeeded, ' + dto.failed + ' failed, '
            + dto.skipped + ' skipped of ' + dto.processed + '.');

        // Nạp lại từ máy chủ TRƯỚC khi vẽ tóm tắt: danh sách phải phản ánh trạng
        // thái thật, còn tóm tắt thì kể lại chuyện vừa xảy ra.
        await load();
        renderBulkResult(dto);
    }

    // ---------------------------------------------------------------
    // Sự kiện
    // ---------------------------------------------------------------

    // Uỷ quyền sự kiện trên tbody: các dòng được vẽ lại sau mỗi lần nạp, nên
    // gắn trực tiếp vào từng nút sẽ mất sau lần vẽ đầu tiên.
    dom.body.addEventListener('click', event => {
        const button = event.target.closest('button[data-act]');
        if (!button) return;
        const item = items[Number(button.dataset.index)];
        if (item) runAction(item, button.dataset.act, button);
    });

    // --- Lựa chọn từng dòng (uỷ quyền: dòng được vẽ lại sau mỗi lần nạp) ---
    dom.body.addEventListener('change', event => {
        const box = event.target.closest('.mod-row-select');
        if (!box) return;
        const item = items[Number(box.dataset.index)];
        if (!item) return;
        if (box.checked) selected.add(itemKey(item));
        else selected.delete(itemKey(item));
        renderBulkBar();
        syncSelectAll();
    });

    // --- Chọn tất cả: CHỈ các mục trên trang hiện tại ---
    dom.selectAll.addEventListener('change', () => {
        if (dom.selectAll.checked) items.forEach(i => selected.add(itemKey(i)));
        else items.forEach(i => selected.delete(itemKey(i)));
        dom.body.querySelectorAll('.mod-row-select').forEach(c => {
            c.checked = dom.selectAll.checked;
        });
        renderBulkBar();
        syncSelectAll();
    });

    dom.bulkClear.addEventListener('click', () => {
        clearSelection();
        dom.selectAll.focus();
    });

    dom.bulkActions.addEventListener('click', event => {
        const button = event.target.closest('button[data-bulk]');
        if (button && !button.disabled) runBulkAction(button.dataset.bulk, button);
    });

    dom.pagination.addEventListener('click', event => {
        const button = event.target.closest('button[data-page]');
        if (!button || button.disabled) return;
        page = Number(button.dataset.page);
        load();
    });

    dom.form.addEventListener('submit', event => {
        event.preventDefault();
        page = 1;
        load();
    });

    dom.reset.addEventListener('click', () => {
        dom.module.value = '';
        dom.state.value = '';
        dom.from.value = '';
        dom.to.value = '';
        dom.search.value = '';
        dom.sort.value = contract.sort.default.field;
        dom.order.value = contract.sort.default.direction;
        page = 1;
        UI.notice(dom.notice, null, null);
        load();
    });

    dom.queue.addEventListener('change', () => {
        currentQueue = dom.queue.value;
        page = 1;
        // Trash Center có đường dẫn riêng; chuyển sang nó thay vì đổi tại chỗ,
        // để địa chỉ trên thanh URL luôn khớp với thứ đang hiển thị.
        if (currentQueue === 'trash') { window.location.href = '/admin/moderation/trash'; return; }
        window.history.replaceState({}, '', `/admin/moderation/queues/${currentQueue}`);
        load();
    });

    dom.refresh.addEventListener('click', () => load());

    // ---------------------------------------------------------------
    // Khởi động: siêu dữ liệu và danh sách chạy SONG SONG
    // ---------------------------------------------------------------
    (async function init() {
        showLoading();

        const [contractRes, modulesRes] = await Promise.all([
            UI.request(`${API}/contract`),
            UI.request(`${API}/modules`)
        ]);

        if (!contractRes.ok) { showError(contractRes.status, contractRes.body); return; }
        if (!modulesRes.ok) { showError(modulesRes.status, modulesRes.body); return; }

        contract = contractRes.body;
        modules = modulesRes.body.modules;
        buildFilterControls();

        await load();
    })();
})();
