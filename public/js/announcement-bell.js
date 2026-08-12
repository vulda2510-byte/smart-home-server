// public/js/announcement-bell.js
// CHUÔNG THÔNG BÁO ở header - có mặt trên mọi trang.
//
// Script này KHÔNG chứa quy tắc quyền: server đã lọc theo người nhận trước khi
// trả dữ liệu, ở đây chỉ vẽ những gì nhận được. escapeHtml lấy từ dom-utils.js
// (nạp sẵn trong header) nên mọi dữ liệu người dùng nhập đều được thoát trước
// khi ghép vào innerHTML.

(function () {
    'use strict';

    const root = document.getElementById('announcementBell');
    if (!root) return; // khách chưa đăng nhập -> không có chuông

    const btn = document.getElementById('announcementBellBtn');
    const badge = document.getElementById('announcementBadge');
    const dropdown = document.getElementById('announcementDropdown');
    const list = document.getElementById('announcementList');
    const markAllBtn = document.getElementById('announcementMarkAll');
    const tabs = Array.from(root.querySelectorAll('.announcement-tab'));

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    let currentTab = 'unread';
    let loaded = false;

    // ---------------------------------------------------------------
    // Số chưa đọc (chấm đỏ)
    // ---------------------------------------------------------------
    async function refreshCount() {
        try {
            const res = await fetch('/api/v1/announcements/unread-count');
            if (!res.ok) return;
            const data = await res.json();
            const unread = Number(data.unread) || 0;
            badge.textContent = unread > 99 ? '99+' : String(unread);
            badge.hidden = unread === 0;
        } catch (_) {
            // Chuông hỏng không được làm hỏng trang: im lặng bỏ qua.
        }
    }

    // ---------------------------------------------------------------
    // Một thẻ thông báo. Đủ các trường đề bài yêu cầu: avatar, tên, vai trò,
    // loại, tiêu đề, nội dung rút gọn, thời điểm, trạng thái đọc, nút hành động.
    // ---------------------------------------------------------------
    function cardHtml(item) {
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
                <p class="announcement-card-text">${esc(item.excerpt || '')}</p>
                <div class="announcement-card-foot">
                    <span class="announcement-time">${esc(shortDate(item.createdAt))}</span>
                    <span class="announcement-state">${item.isRead ? 'Read' : 'Unread'}</span>
                    <a href="${esc(item.actionUrl || '/profile/announcements')}"
                       class="announcement-action" data-action="open">${esc(item.actionLabel || 'View details')}</a>
                </div>
            </article>
        `;
    }

    async function load(tab) {
        list.innerHTML = '<p class="announcement-empty">Loading…</p>';
        try {
            const res = await fetch(`/api/v1/announcements/inbox?tab=${encodeURIComponent(tab)}&limit=10`);
            const data = await res.json();

            if (!res.ok || !data.success) {
                list.innerHTML = `<p class="announcement-empty">${esc(data.message || 'Could not load announcements.')}</p>`;
                return;
            }
            if (!data.rows || data.rows.length === 0) {
                list.innerHTML = tab === 'read'
                    ? '<p class="announcement-empty">You have not read any announcements yet.</p>'
                    : '<p class="announcement-empty">No new announcements.</p>';
                return;
            }
            // Server đã xếp "chưa đọc trước, mới nhất trước" ngay trong SQL,
            // nên phía client không sắp xếp lại (tránh hai thứ tự khác nhau).
            list.innerHTML = data.rows.map(cardHtml).join('');
        } catch (_) {
            list.innerHTML = '<p class="announcement-empty">Could not load announcements.</p>';
        }
    }

    // ---------------------------------------------------------------
    // Đánh dấu đã đọc
    // ---------------------------------------------------------------
    async function markRead(id) {
        try {
            await fetch(`/api/v1/announcements/inbox/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
            await refreshCount();
        } catch (_) { /* bỏ qua */ }
    }

    // ---------------------------------------------------------------
    // Sự kiện
    // ---------------------------------------------------------------
    function openDropdown() {
        dropdown.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        if (!loaded) {
            loaded = true;
            load(currentTab);
        }
    }

    function closeDropdown() {
        dropdown.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
    }

    btn.addEventListener('click', (event) => {
        event.stopPropagation();
        if (dropdown.hidden) openDropdown();
        else closeDropdown();
    });

    // Bấm ra ngoài / Esc thì đóng - hành vi quen thuộc của mọi dropdown.
    document.addEventListener('click', (event) => {
        if (!dropdown.hidden && !root.contains(event.target)) closeDropdown();
    });
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !dropdown.hidden) closeDropdown();
    });

    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentTab = tab.dataset.tab;
            load(currentTab);
        });
    });

    markAllBtn.addEventListener('click', async () => {
        try {
            await fetch('/api/v1/announcements/inbox/read-all', { method: 'PATCH' });
            await refreshCount();
            await load(currentTab);
        } catch (_) { /* bỏ qua */ }
    });

    // Mở một thông báo = đã đọc. Uỷ quyền sự kiện nên thẻ do JS chèn sau vẫn chạy.
    list.addEventListener('click', async (event) => {
        const card = event.target.closest('.announcement-card');
        if (!card) return;

        const id = card.dataset.id;
        if (card.classList.contains('is-unread')) {
            card.classList.replace('is-unread', 'is-read');
            await markRead(id);
        }
        // Thẻ <a> tự điều hướng; không chặn hành vi mặc định.
    });

    refreshCount();
})();
