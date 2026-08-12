// public/js/admin-announcements.js
// Admin > Announcements.
//
// Quyền admin do authorize('admin') ở tầng route và assertIsAdmin ở tầng
// service quyết định; script này chỉ vẽ và gọi API. Nút nào bấm được là do
// TRẠNG THÁI của thông báo, không phải do vai trò - vai trò đã được chặn trước.

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    const list = document.getElementById('anAdminList');
    const shown = document.getElementById('anAdminShown');
    const createForm = document.getElementById('anAdminCreateForm');

    const searchInput = document.getElementById('anAdminSearch');
    const statusFilter = document.getElementById('anAdminStatusFilter');
    const typeFilter = document.getElementById('anAdminTypeFilter');
    const channelFilter = document.getElementById('anAdminChannelFilter');
    const sourceFilter = document.getElementById('anAdminSourceFilter');
    const resetBtn = document.getElementById('anAdminResetFilters');

    let searchTimer = null;

    function emptyState(icon, title, text) {
        return `
            <div class="empty-state">
                <i class="fa-regular ${icon} empty-state-icon"></i>
                <p class="empty-state-title">${esc(title)}</p>
                ${text ? `<p class="empty-state-text">${esc(text)}</p>` : ''}
            </div>`;
    }

    // ---------------------------------------------------------------
    // Một dòng thông báo
    // ---------------------------------------------------------------
    function actionsHtml(item) {
        const buttons = [];
        const id = esc(item.id);

        // Luồng duyệt: pending -> approved -> published, hoặc rejected.
        if (item.status === 'pending') {
            buttons.push(`<button type="button" class="btn-gold-outline" data-act="approve" data-id="${id}">Approve</button>`);
            buttons.push(`<button type="button" class="btn-gold-solid" data-act="publish" data-id="${id}">Approve &amp; Publish</button>`);
            buttons.push(`<button type="button" class="btn-danger-outline" data-act="reject" data-id="${id}">Reject</button>`);
        }
        if (item.status === 'approved') {
            buttons.push(`<button type="button" class="btn-gold-solid" data-act="publish" data-id="${id}">Publish</button>`);
            buttons.push(`<button type="button" class="btn-danger-outline" data-act="reject" data-id="${id}">Reject</button>`);
        }
        if (item.status === 'rejected') {
            buttons.push(`<button type="button" class="btn-gold-outline" data-act="approve" data-id="${id}">Approve</button>`);
        }
        if (item.status === 'published') {
            buttons.push(`<button type="button" class="btn-gold-outline" data-act="archive" data-id="${id}">Archive</button>`);
        }
        buttons.push(`<button type="button" class="btn-danger-outline" data-act="delete" data-id="${id}">Delete</button>`);

        return `<div class="announcement-admin-actions">${buttons.join('')}</div>`;
    }

    function rowHtml(item) {
        const sender = item.sender;
        const meta = [];
        meta.push(`From: ${esc(sender ? sender.name : 'System')}${sender ? ` (${esc(sender.role)})` : ''}`);
        meta.push(`Delivery: ${esc(String(item.channel || 'website').replace('_', ' + '))}`);
        meta.push(`Audience: ${esc(item.audience === 'role' ? `${item.audienceRole} members` : item.audience)}`);
        meta.push(`Created ${esc(shortDate(item.createdAt))}`);
        if (item.publishedAt) meta.push(`Published ${esc(shortDate(item.publishedAt))}`);
        if (item.expiresAt) meta.push(`Expires ${esc(shortDate(item.expiresAt))}`);
        if (item.recipientCount !== null && item.recipientCount !== undefined) {
            meta.push(`Recipients: ${Number(item.recipientCount)} (${Number(item.readCount || 0)} read)`);
        }
        if (item.isAutomatic) meta.push('Generated automatically');

        return `
            <article class="announcement-card is-read" data-id="${esc(item.id)}">
                <div class="announcement-card-head">
                    <span class="announcement-type">${esc(item.typeLabel || '')}</span>
                    <span class="announcement-status announcement-status-${esc(item.status)}">${esc(item.status)}</span>
                </div>
                <h4 class="announcement-card-title">${esc(item.title || '')}</h4>
                <p class="announcement-card-text">${esc(item.content || '')}</p>
                ${item.rejectReason ? `<p class="announcement-card-text"><strong>Rejected because:</strong> ${esc(item.rejectReason)}</p>` : ''}
                <div class="announcement-meta">${meta.map(m => `<span>${m}</span>`).join('')}</div>
                ${actionsHtml(item)}
            </article>`;
    }

    // ---------------------------------------------------------------
    // Nạp dữ liệu
    // ---------------------------------------------------------------
    function buildQuery() {
        const params = new URLSearchParams({ limit: '30' });
        if (searchInput.value.trim()) params.set('search', searchInput.value.trim());
        if (statusFilter.value) params.set('status', statusFilter.value);
        if (typeFilter.value) params.set('type', typeFilter.value);
        if (channelFilter.value) params.set('channel', channelFilter.value);
        if (sourceFilter.value) params.set('source', sourceFilter.value);
        return params.toString();
    }

    async function loadList() {
        list.innerHTML = emptyState('fa-hourglass', 'Loading announcements…');
        try {
            const res = await fetch(`/api/v1/announcements/admin?${buildQuery()}`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                list.innerHTML = emptyState('fa-circle-xmark', 'Could not load announcements', data.message || '');
                return;
            }
            shown.textContent = `${data.rows.length} of ${data.count}`;
            list.innerHTML = data.rows.length
                ? data.rows.map(rowHtml).join('')
                : emptyState('fa-bell', 'Nothing matches these filters');
        } catch (_) {
            list.innerHTML = emptyState('fa-circle-xmark', 'Could not load announcements');
        }
    }

    async function loadSummary() {
        try {
            const res = await fetch('/api/v1/announcements/admin/summary');
            const data = await res.json();
            if (!res.ok || !data.success) return;
            const s = data.data;
            const set = (id, value) => {
                const el = document.getElementById(id);
                if (el) el.textContent = String(value);
            };
            set('anAdminTotal', s.total);
            set('anAdminPending', s.pending);
            set('anAdminApproved', s.approved);
            set('anAdminPublished', s.published);
            set('anAdminRejected', s.rejected);
            set('anAdminArchived', s.archived);
        } catch (_) { /* thẻ giữ dấu '—' */ }
    }

    async function refresh() {
        await Promise.all([loadList(), loadSummary()]);
    }

    // ---------------------------------------------------------------
    // Thao tác duyệt
    // ---------------------------------------------------------------
    async function callAction(id, action, body) {
        const method = action === 'delete' ? 'DELETE' : 'PATCH';
        const url = action === 'delete'
            ? `/api/v1/announcements/${encodeURIComponent(id)}`
            : `/api/v1/announcements/${encodeURIComponent(id)}/${action}`;

        const res = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: body ? JSON.stringify(body) : undefined
        });
        const data = await res.json();

        if (!res.ok || !data.success) {
            AppNotify.show({ type: 'error', title: 'Action failed', message: data.message || 'Could not complete the action.' });
            return;
        }
        AppNotify.show({ type: 'success', title: 'Done', message: data.message });
        await refresh();
    }

    list.addEventListener('click', (event) => {
        const button = event.target.closest('[data-act]');
        if (!button) return;

        const { act, id } = button.dataset;

        // Xoá là thao tác không lấy lại được -> hỏi trước.
        if (act === 'delete') {
            AppNotify.show({
                type: 'confirm',
                title: 'Delete announcement',
                message: 'This removes the announcement for everyone who received it. Continue?',
                confirmText: 'Delete',
                cancelText: 'Cancel',
                onConfirm: () => callAction(id, 'delete')
            });
            return;
        }

        // Lý do từ chối được gửi lại cho tác giả nên hỏi rõ ràng.
        if (act === 'reject') {
            const reason = prompt('Reason for rejection (optional) — it is sent to the author:');
            // Bấm Cancel ở một ô ghi rõ "(optional)" nghĩa là "không nêu lý do",
            // KHÔNG phải "huỷ luôn thao tác" - nếu không người dùng bấm Esc sẽ
            // thấy thao tác im lặng không xảy ra gì.
            AppNotify.show({
                type: 'confirm',
                title: 'Reject announcement',
                message: 'The author will be notified that this announcement was rejected.',
                confirmText: 'Reject',
                cancelText: 'Cancel',
                onConfirm: () => callAction(id, 'reject', { reason: reason === null ? '' : reason })
            });
            return;
        }

        callAction(id, act);
    });

    // ---------------------------------------------------------------
    // Bộ lọc
    // ---------------------------------------------------------------
    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(loadList, 300);
    });
    [statusFilter, typeFilter, channelFilter, sourceFilter].forEach(el => {
        el.addEventListener('change', loadList);
    });
    resetBtn.addEventListener('click', () => {
        searchInput.value = '';
        statusFilter.value = '';
        typeFilter.value = '';
        channelFilter.value = '';
        sourceFilter.value = '';
        loadList();
    });

    // ---------------------------------------------------------------
    // Soạn thông báo mới
    // ---------------------------------------------------------------
    createForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const payload = {
            type: document.getElementById('anAdminType').value,
            channel: document.getElementById('anAdminChannel').value,
            title: document.getElementById('anAdminTitle').value.trim(),
            content: document.getElementById('anAdminContent').value.trim()
        };

        try {
            const res = await fetch('/api/v1/announcements', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();

            if (!res.ok || !data.success) {
                AppNotify.show({ type: 'error', title: 'Not sent', message: data.message || 'Could not send the announcement.' });
                return;
            }
            AppNotify.show({ type: 'success', title: 'Sent', message: data.message });
            createForm.reset();
            await refresh();
        } catch (_) {
            AppNotify.show({ type: 'error', title: 'Not sent', message: 'Could not reach the server.' });
        }
    });

    refresh();
})();
