// public/js/admin-feedback.js
// Admin > Feedback.
//
// Quyền admin do authorize('admin') ở tầng route và assertIsAdmin ở tầng
// service quyết định; script này chỉ vẽ và gọi API. Nút đổi trạng thái nào bấm
// được là do LUỒNG TRẠNG THÁI mà server trả về (allowedNextStatuses), không
// phải do một bản sao quy tắc viết lại ở đây.

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    const body = document.getElementById('fbAdminBody');
    if (!body) return;

    const shown = document.getElementById('fbAdminShown');
    const pagination = document.getElementById('fbAdminPagination');
    const selectAll = document.getElementById('fbAdminSelectAll');

    const filters = {
        search: document.getElementById('fbAdminSearch'),
        status: document.getElementById('fbAdminStatus'),
        rating: document.getElementById('fbAdminRating'),
        category: document.getElementById('fbAdminCategory'),
        sender: document.getElementById('fbAdminSender'),
        dateFrom: document.getElementById('fbAdminFrom'),
        dateTo: document.getElementById('fbAdminTo'),
        sort: document.getElementById('fbAdminSort')
    };
    const resetBtn = document.getElementById('fbAdminReset');

    const bulkAction = document.getElementById('fbAdminBulkAction');
    const bulkApply = document.getElementById('fbAdminBulkApply');
    const selectedCount = document.getElementById('fbAdminSelectedCount');

    const detail = document.getElementById('fbAdminDetail');
    const detailBody = document.getElementById('fbAdminDetailBody');
    const detailClose = document.getElementById('fbAdminDetailClose');

    const LIMIT = 20;
    let page = 1;
    let searchTimer = null;

    function starsText(rating) {
        const n = Number(rating) || 0;
        return `${'★'.repeat(n)}${'☆'.repeat(5 - n)}`;
    }

    // ---------------------------------------------------------------
    // Truy vấn dùng chung cho bảng VÀ thẻ thống kê, nên hai bên không
    // bao giờ đếm trên hai tập dòng khác nhau.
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
    // Thống kê
    // ---------------------------------------------------------------
    function distributionHtml(items) {
        return items.map(i => `<li><span>${esc(i.label)}</span><strong>${Number(i.total)}</strong></li>`).join('');
    }

    async function loadSummary() {
        try {
            const res = await fetch(`/api/v1/feedback/admin/summary?${filterParams().toString()}`);
            const data = await res.json();
            if (!res.ok || !data.success) return;

            const s = data.data;
            document.getElementById('fbAdminTotal').textContent = s.total;
            // Điểm trung bình đã được server làm tròn - không tự tính lại.
            document.getElementById('fbAdminAverage').textContent = s.total ? s.averageRating.toFixed(1) : '—';
            document.getElementById('fbAdminWeekly').textContent = s.weekly;
            document.getElementById('fbAdminMonthly').textContent = s.monthly;
            document.getElementById('fbAdminNew').textContent = s.byStatus.new || 0;
            document.getElementById('fbAdminProgress').textContent = s.byStatus.in_progress || 0;

            document.getElementById('fbAdminStatusDist').innerHTML = distributionHtml(s.statusDistribution);
            document.getElementById('fbAdminCategoryDist').innerHTML = distributionHtml(s.categoryDistribution);
        } catch (_) { /* thẻ giữ nguyên dấu — */ }
    }

    // ---------------------------------------------------------------
    // Bảng
    // ---------------------------------------------------------------
    function rowHtml(item) {
        const sender = item.sender;
        return `
            <tr data-id="${esc(item.id)}">
                <td><input type="checkbox" class="fb-select" value="${esc(item.id)}" aria-label="Select ${esc(item.ticketNumber)}"></td>
                <td><code>${esc(item.ticketNumber)}</code></td>
                <td>${esc(shortDate(item.createdAt))}</td>
                <td>
                    ${esc(sender.name)}
                    <span class="fb-sender-type">${item.isGuest ? 'Guest' : 'Member'}</span>
                </td>
                <td title="${Number(item.rating)} of 5">${starsText(item.rating)}</td>
                <td>${esc(item.categoryLabel)}</td>
                <td><span class="fb-status fb-status-${esc(item.status)}">${esc(item.statusLabel)}</span></td>
                <td>${sender.email ? `<a href="mailto:${esc(sender.email)}">${esc(sender.email)}</a>` : '—'}</td>
                <td>${esc(shortDate(item.updatedAt))}</td>
                <td><button type="button" class="btn-gold-outline" data-act="view" data-id="${esc(item.id)}">View</button></td>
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
        body.innerHTML = '<tr><td colspan="10" class="text-center text-muted">Loading feedback…</td></tr>';
        try {
            const params = filterParams();
            params.set('page', String(page));
            params.set('limit', String(LIMIT));

            const res = await fetch(`/api/v1/feedback/admin?${params.toString()}`);
            const data = await res.json();

            if (!res.ok || !data.success) {
                body.innerHTML = `<tr><td colspan="10" class="text-center text-muted">${esc(data.message || 'Could not load feedback')}</td></tr>`;
                pagination.innerHTML = '';
                return;
            }

            shown.textContent = `${data.rows.length} of ${data.count}`;
            body.innerHTML = data.rows.length
                ? data.rows.map(rowHtml).join('')
                : '<tr><td colspan="10" class="text-center text-muted">Nothing matches these filters</td></tr>';
            renderPagination(data.count);
            syncSelection();
        } catch (_) {
            body.innerHTML = '<tr><td colspan="10" class="text-center text-muted">Could not load feedback</td></tr>';
            pagination.innerHTML = '';
        }
    }

    function reload() {
        loadList();
        loadSummary();
    }

    // ---------------------------------------------------------------
    // Chọn dòng + thao tác hàng loạt
    // ---------------------------------------------------------------
    function selectedIds() {
        return Array.from(body.querySelectorAll('.fb-select:checked')).map(el => el.value);
    }

    function syncSelection() {
        const ids = selectedIds();
        bulkApply.disabled = ids.length === 0;
        selectedCount.textContent = ids.length
            ? `${ids.length} row${ids.length > 1 ? 's' : ''} selected`
            : 'No rows selected';
        const all = body.querySelectorAll('.fb-select');
        selectAll.checked = all.length > 0 && ids.length === all.length;
    }

    selectAll.addEventListener('change', () => {
        body.querySelectorAll('.fb-select').forEach(el => { el.checked = selectAll.checked; });
        syncSelection();
    });

    body.addEventListener('change', (event) => {
        if (event.target.classList.contains('fb-select')) syncSelection();
    });

    bulkApply.addEventListener('click', async () => {
        const ids = selectedIds();
        if (!ids.length) return;

        const action = bulkAction.value;
        const label = { archive: 'archive', spam: 'mark as spam', delete: 'soft delete' }[action];
        if (!window.confirm(`Are you sure you want to ${label} ${ids.length} entr${ids.length > 1 ? 'ies' : 'y'}?`)) return;

        bulkApply.disabled = true;
        try {
            const res = await fetch('/api/v1/feedback/bulk', {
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
    // Chi tiết
    // ---------------------------------------------------------------
    function detailHtml(item) {
        const s = item.sender;
        const t = item.technical;

        const statusButtons = (item.allowedNextStatuses || [])
            .map(next => `<button type="button" class="btn-gold-outline" data-act="status" data-id="${esc(item.id)}" data-status="${esc(next)}">Move to ${esc(next.replace('_', ' '))}</button>`)
            .join('');

        const fact = (label, value) =>
            `<dt>${esc(label)}</dt><dd>${value === null || value === undefined || value === '' ? '—' : esc(value)}</dd>`;

        return `
            <div class="fb-detail-head">
                <span class="fb-stars">${starsText(item.rating)}</span>
                <span class="fb-status fb-status-${esc(item.status)}">${esc(item.statusLabel)}</span>
                <code>${esc(item.ticketNumber)}</code>
            </div>

            <p class="fb-detail-message">${esc(item.message)}</p>

            <div class="form-row-2">
                <dl class="about-facts">
                    ${fact('Sender', s.name)}
                    ${fact('Type', item.isGuest ? 'Guest' : 'Member')}
                    ${fact('Email', s.email)}
                    ${fact('Phone', s.phone)}
                    ${fact('Category', item.categoryLabel)}
                    ${fact('Submitted', shortDate(item.createdAt))}
                </dl>
                <dl class="about-facts">
                    ${fact('IP address', t.ipAddress)}
                    ${fact('Browser', t.browser)}
                    ${fact('Platform', t.platform)}
                    ${fact('Device', t.deviceType)}
                    ${fact('Page URL', t.pageUrl)}
                    ${fact('Login state', t.loginState)}
                </dl>
            </div>

            <div class="form-group">
                <label class="admin-field-label" for="fbDetailNote">
                    Internal note (never shown to the user)
                </label>
                <textarea id="fbDetailNote" rows="3" maxlength="20000">${esc(item.adminNote || '')}</textarea>
                <div class="form-actions">
                    <button type="button" class="btn-gold-outline" data-act="note" data-id="${esc(item.id)}">Save note</button>
                </div>
            </div>

            <div class="form-group">
                <label class="admin-field-label" for="fbDetailReply">Send a reply</label>
                ${item.hasReply
                    ? `<p class="field-hint">Last replied ${esc(shortDate(item.repliedAt))}${item.repliedBy ? ` by ${esc(item.repliedBy)}` : ''}. Sending adds a NEW reply to the history below - it never overwrites an earlier one.</p>`
                    : ''}
                <!-- Ô soạn thư để TRỐNG, không nạp sẵn câu trả lời cũ: từ Phần 4
                     mỗi lần gửi là một câu trả lời MỚI nối vào lịch sử, nên hiện
                     lại nội dung cũ sẽ khiến admin vô tình gửi trùng. -->
                <textarea id="fbDetailReply" rows="4" maxlength="20000" placeholder="Write your reply…"></textarea>
                <p class="field-hint">
                    ${item.isGuest
                        ? 'This guest will be answered by email.'
                        : 'Sent as a website notification, plus email when the member allows it.'}
                </p>
                <div class="form-actions">
                    <button type="button" class="btn-gold-solid" data-act="reply" data-id="${esc(item.id)}">Send reply</button>
                </div>
            </div>

            <div class="form-group">
                <span class="admin-field-label">Status</span>
                <div class="fb-actions">${statusButtons || '<span class="field-hint">No further status change is available.</span>'}</div>
            </div>

            <div class="form-actions">
                <button type="button" class="btn-danger-outline" data-act="delete" data-id="${esc(item.id)}">Soft delete</button>
            </div>

            <!-- Lịch sử đầy đủ, gồm cả ghi chú nội bộ (service chỉ kèm chúng khi
                 người gọi là admin). -->
            <div class="st-panel" id="fbDetailHistory"></div>`;
    }

    async function openDetail(id) {
        detail.hidden = false;
        detailBody.innerHTML = '<p class="text-muted">Loading…</p>';
        detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
        try {
            const res = await fetch(`/api/v1/feedback/${encodeURIComponent(id)}`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                detailBody.innerHTML = `<p class="text-muted">${esc(data.message || 'Could not load this feedback')}</p>`;
                return;
            }
            detailBody.innerHTML = detailHtml(data.data);
            // Lịch sử nạp riêng sau khi khung chi tiết đã hiện: admin thấy nội
            // dung phiếu ngay, không phải chờ cả hai truy vấn xong.
            await window.loadSupportTimeline('feedback', id, document.getElementById('fbDetailHistory'));
        } catch (_) {
            detailBody.innerHTML = '<p class="text-muted">Could not load this feedback</p>';
        }
    }

    detailClose.addEventListener('click', () => { detail.hidden = true; });

    // ---------------------------------------------------------------
    // Hành động
    // ---------------------------------------------------------------
    async function send(url, options, okMessage) {
        try {
            const res = await fetch(url, options);
            const data = await res.json();
            if (!res.ok || !data.success) {
                window.alert(data.message || 'The action could not be completed.');
                return null;
            }
            if (okMessage) window.alert(okMessage);
            return data;
        } catch (_) {
            window.alert('The action could not be completed.');
            return null;
        }
    }

    body.addEventListener('click', (event) => {
        const button = event.target.closest('[data-act="view"]');
        if (button) openDetail(button.dataset.id);
    });

    detailBody.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-act]');
        if (!button) return;

        const id = button.dataset.id;
        const act = button.dataset.act;
        button.disabled = true;

        try {
            if (act === 'status') {
                const done = await send(`/api/v1/feedback/${encodeURIComponent(id)}/status`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status: button.dataset.status })
                });
                if (done) { await openDetail(id); reload(); }
                return;
            }

            if (act === 'note') {
                const note = document.getElementById('fbDetailNote').value;
                await send(`/api/v1/feedback/${encodeURIComponent(id)}/note`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ note })
                }, 'Internal note saved.');
                return;
            }

            if (act === 'reply') {
                const message = document.getElementById('fbDetailReply').value.trim();
                if (!message) { window.alert('The reply message cannot be empty.'); return; }
                const done = await send(`/api/v1/feedback/${encodeURIComponent(id)}/reply`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ message })
                }, 'Reply sent.');
                if (done) { await openDetail(id); reload(); }
                return;
            }

            if (act === 'delete') {
                const confirmed = await window.LifecycleUI.confirmAction({
                    title: 'Delete this feedback?',
                    lead: 'This feedback will be moved to Trash and hidden from the list.',
                    detail: 'It is not erased - it can still be restored afterwards.',
                    confirmLabel: 'Delete feedback',
                    danger: true
                });
                if (!confirmed) return;
                const done = await send(`/api/v1/feedback/${encodeURIComponent(id)}`, { method: 'DELETE' });
                if (done) { detail.hidden = true; reload(); }
            }
        } finally {
            button.disabled = false;
        }
    });

    // ---------------------------------------------------------------
    // Tra cứu mã phiếu (Sprint 7, Phần 4)
    // ---------------------------------------------------------------
    // Dùng chung endpoint /support-center/lookup với trang Support Center, nên
    // quy tắc nhận diện tiền tố chỉ tồn tại ở MỘT nơi (server).
    const lookupInput = document.getElementById('fbAdminLookup');
    const lookupBtn = document.getElementById('fbAdminLookupBtn');
    const lookupHint = document.getElementById('fbAdminLookupHint');

    async function openByTicket() {
        const ticket = lookupInput.value.trim();
        if (!ticket) { lookupHint.textContent = 'Enter a ticket number.'; return; }

        lookupBtn.disabled = true;
        lookupHint.textContent = 'Looking up…';
        try {
            const res = await fetch(`/api/v1/support-center/lookup?ticket=${encodeURIComponent(ticket)}`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                lookupHint.textContent = data.message || 'Ticket not found.';
                return;
            }
            // Mã của module KHÁC vẫn tra được - chỉ ra đúng nơi xử lý nó thay vì
            // báo "không tìm thấy", vì phiếu đó có tồn tại.
            if (data.data.module !== 'feedback') {
                lookupHint.innerHTML = 'That is a contact ticket - open it in '
                    + '<a href="/admin/contact">Contact Requests</a>.';
                return;
            }
            lookupHint.textContent = '';
            await openDetail(data.data.ticket.id);
        } catch (_) {
            lookupHint.textContent = 'Ticket lookup failed.';
        } finally {
            lookupBtn.disabled = false;
        }
    }

    lookupBtn.addEventListener('click', openByTicket);
    lookupInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') { event.preventDefault(); openByTicket(); }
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

    Object.entries(filters)
        .filter(([key]) => key !== 'search')
        .forEach(([, el]) => el.addEventListener('change', () => { page = 1; reload(); }));

    resetBtn.addEventListener('click', () => {
        Object.values(filters).forEach(el => { el.value = ''; });
        filters.sort.value = 'newest';
        page = 1;
        reload();
    });

    reload();
})();
