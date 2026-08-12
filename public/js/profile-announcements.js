// public/js/profile-announcements.js
// Profile > Announcement.
//
// Không chứa quy tắc quyền: form "Submit" chỉ được EJS vẽ ra khi service nói
// người này có quyền, và server vẫn kiểm tra lại mọi lần POST. Nếu người dùng
// tự gọi API bằng tay thì service trả 403/429 và thông báo hiện ra ở đây.

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    const inboxList = document.getElementById('anInboxList');
    const sentList = document.getElementById('anSentList');
    const quotaBox = document.getElementById('anQuota');
    const createForm = document.getElementById('anCreateForm');
    const markAllBtn = document.getElementById('anMarkAllBtn');

    const inboxTabs = Array.from(document.querySelectorAll('[data-inbox-tab]'));
    const sentTabs = Array.from(document.querySelectorAll('[data-sent-tab]'));

    let inboxTab = 'unread';
    let sentStatus = '';

    function emptyState(icon, title, text) {
        return `
            <div class="empty-state">
                <i class="fa-regular ${icon} empty-state-icon"></i>
                <p class="empty-state-title">${esc(title)}</p>
                ${text ? `<p class="empty-state-text">${esc(text)}</p>` : ''}
            </div>`;
    }

    // ---------------------------------------------------------------
    // Hộp thư
    // ---------------------------------------------------------------
    function inboxCardHtml(item) {
        const sender = item.sender || {};
        const avatar = sender.avatarUrl
            ? `<img src="${esc(sender.avatarUrl)}" alt="" class="announcement-avatar"
                    data-fallback-icon="🔔" data-fallback-class="announcement-avatar announcement-avatar-fallback">`
            : `<span class="announcement-avatar announcement-avatar-fallback">${esc((sender.name || 'J').charAt(0).toUpperCase())}</span>`;

        return `
            <article class="announcement-card ${item.isRead ? 'is-read' : 'is-unread'}" data-id="${esc(item.id)}">
                <div class="announcement-card-head">
                    ${avatar}
                    <div class="announcement-card-identity">
                        <span class="announcement-sender">${esc(sender.name || 'James Thew')}</span>
                        <span class="announcement-role">${esc(sender.role || 'system')}</span>
                    </div>
                    <span class="announcement-type">${esc(item.typeLabel || '')}</span>
                </div>
                <h4 class="announcement-card-title">${esc(item.title || '')}</h4>
                <p class="announcement-card-text">${esc(item.content || '')}</p>
                <div class="announcement-card-foot">
                    <span class="announcement-time">${esc(shortDate(item.createdAt))}</span>
                    <span class="announcement-state">${item.isRead ? 'Read' : 'Unread'}</span>
                    <a href="${esc(item.actionUrl || '#')}" class="announcement-action">${esc(item.actionLabel || 'View details')}</a>
                    <button type="button" class="announcement-link-btn" data-remove="${esc(item.id)}">Delete</button>
                </div>
            </article>`;
    }

    async function loadInbox() {
        inboxList.innerHTML = emptyState('fa-hourglass', 'Loading announcements…');
        try {
            const res = await fetch(`/api/v1/announcements/inbox?tab=${encodeURIComponent(inboxTab)}&limit=50`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                inboxList.innerHTML = emptyState('fa-circle-xmark', 'Could not load announcements', data.message || '');
                return;
            }
            if (!data.rows.length) {
                inboxList.innerHTML = emptyState(
                    'fa-bell',
                    inboxTab === 'read' ? 'Nothing read yet' : 'No announcements',
                    'Announcements sent to you will appear here.'
                );
                return;
            }
            inboxList.innerHTML = data.rows.map(inboxCardHtml).join('');
        } catch (_) {
            inboxList.innerHTML = emptyState('fa-circle-xmark', 'Could not load announcements');
        }
    }

    // ---------------------------------------------------------------
    // Đã gửi
    // ---------------------------------------------------------------
    function sentCardHtml(item) {
        const meta = [];
        meta.push(`Created ${esc(shortDate(item.createdAt))}`);
        if (item.publishedAt) meta.push(`Published ${esc(shortDate(item.publishedAt))}`);
        if (item.expiresAt) meta.push(`Expires ${esc(shortDate(item.expiresAt))}`);
        meta.push(`Delivery: ${esc(String(item.channel || 'website').replace('_', ' + '))}`);

        return `
            <article class="announcement-card is-read">
                <div class="announcement-card-head">
                    <span class="announcement-type">${esc(item.typeLabel || '')}</span>
                    <span class="announcement-status announcement-status-${esc(item.status)}">${esc(item.status)}</span>
                </div>
                <h4 class="announcement-card-title">${esc(item.title || '')}</h4>
                <p class="announcement-card-text">${esc(item.content || '')}</p>
                ${item.rejectReason ? `<p class="announcement-card-text"><strong>Reason:</strong> ${esc(item.rejectReason)}</p>` : ''}
                <div class="announcement-meta">${meta.map(m => `<span>${m}</span>`).join('')}</div>
            </article>`;
    }

    async function loadSent() {
        if (!sentList) return;
        sentList.innerHTML = emptyState('fa-hourglass', 'Loading…');
        try {
            const url = `/api/v1/announcements/mine?limit=50${sentStatus ? `&status=${encodeURIComponent(sentStatus)}` : ''}`;
            const res = await fetch(url);
            const data = await res.json();
            if (!res.ok || !data.success) {
                sentList.innerHTML = emptyState('fa-circle-xmark', 'Could not load submissions', data.message || '');
                return;
            }
            if (!data.rows.length) {
                sentList.innerHTML = emptyState('fa-paper-plane', 'Nothing here yet',
                    'Announcements you submit will be listed here with their review status.');
                return;
            }
            sentList.innerHTML = data.rows.map(sentCardHtml).join('');
        } catch (_) {
            sentList.innerHTML = emptyState('fa-circle-xmark', 'Could not load submissions');
        }
    }

    // ---------------------------------------------------------------
    // Số liệu + hạn mức
    // ---------------------------------------------------------------
    function setStat(id, value) {
        const el = document.getElementById(id);
        if (el) el.textContent = String(value);
    }

    function renderQuota(quota) {
        if (!quotaBox || !quota) return;
        if (quota.unlimited) {
            quotaBox.innerHTML = '<span>No sending limits on this account.</span>';
            return;
        }
        const part = (label, bucket) => {
            const cls = bucket.remaining <= 0 ? ' class="announcement-quota-exhausted"' : '';
            return `<span${cls}>${esc(label)}: <strong>${bucket.used}/${bucket.max}</strong></span>`;
        };
        const parts = [part('Today', quota.daily), part('This week', quota.weekly)];
        if (quota.global) {
            parts.push(part('Global today', quota.global.daily));
            parts.push(part('Global this week', quota.global.weekly));
        }
        quotaBox.innerHTML = parts.join('');
    }

    async function loadOverview() {
        try {
            const res = await fetch('/api/v1/announcements/overview');
            const data = await res.json();
            if (!res.ok || !data.success) return;
            const o = data.data;
            setStat('anStatUnread', o.unread);
            setStat('anStatRead', o.read);
            setStat('anStatSent', o.sent);
            setStat('anStatPending', o.pending);
            setStat('anStatRejected', o.rejected);
            setStat('anStatArchived', o.archived);
            renderQuota(o.quota);
        } catch (_) { /* giữ nguyên số do server render */ }
    }

    // ---------------------------------------------------------------
    // Sự kiện
    // ---------------------------------------------------------------
    inboxTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            inboxTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            inboxTab = tab.dataset.inboxTab;
            loadInbox();
        });
    });

    sentTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            sentTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            sentStatus = tab.dataset.sentTab;
            loadSent();
        });
    });

    if (markAllBtn) {
        markAllBtn.addEventListener('click', async () => {
            await fetch('/api/v1/announcements/inbox/read-all', { method: 'PATCH' });
            await Promise.all([loadInbox(), loadOverview()]);
        });
    }

    // Uỷ quyền sự kiện: mở = đã đọc, nút Delete chỉ xoá khỏi hộp của chính mình.
    inboxList.addEventListener('click', async (event) => {
        const removeId = event.target.dataset ? event.target.dataset.remove : null;
        if (removeId) {
            event.preventDefault();
            AppNotify.show({
                type: 'confirm',
                title: 'Remove announcement',
                message: 'This only removes it from your own inbox. Continue?',
                confirmText: 'Remove',
                cancelText: 'Cancel',
                onConfirm: async () => {
                    await fetch(`/api/v1/announcements/inbox/${encodeURIComponent(removeId)}`, { method: 'DELETE' });
                    await Promise.all([loadInbox(), loadOverview()]);
                }
            });
            return;
        }

        const card = event.target.closest('.announcement-card');
        if (!card || !card.classList.contains('is-unread')) return;
        card.classList.replace('is-unread', 'is-read');
        await fetch(`/api/v1/announcements/inbox/${encodeURIComponent(card.dataset.id)}/read`, { method: 'PATCH' });
        loadOverview();
    });

    if (createForm) {
        createForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const channelField = document.getElementById('anChannel');
            const payload = {
                type: document.getElementById('anType').value,
                title: document.getElementById('anTitle').value.trim(),
                content: document.getElementById('anContent').value.trim()
            };
            // Trường kênh chỉ tồn tại với admin; người khác không gửi trường này.
            if (channelField) payload.channel = channelField.value;

            try {
                const res = await fetch('/api/v1/announcements', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                const data = await res.json();

                if (!res.ok || !data.success) {
                    AppNotify.show({ type: 'error', title: 'Not sent', message: data.message || 'Could not submit the announcement.' });
                    return;
                }
                AppNotify.show({ type: 'success', title: 'Done', message: data.message });
                createForm.reset();
                await Promise.all([loadSent(), loadOverview(), loadInbox()]);
            } catch (_) {
                AppNotify.show({ type: 'error', title: 'Not sent', message: 'Could not reach the server.' });
            }
        });
    }

    loadInbox();
    loadSent();
    loadOverview();
})();
