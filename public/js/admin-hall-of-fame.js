// public/js/admin-hall-of-fame.js
// Admin > Hall of Fame (Sprint 5 Extension).
//
// Trang này KHÔNG tạo được người thắng - không có nút "New", không có POST.
// Việc chọn người thắng chỉ diễn ra ở Contest Detail > Winner Panel; ở đây chỉ
// quản lý cách TRƯNG BÀY các giải đã có.
//
// Quyền admin do route + service quyết định; script không kiểm tra quyền.

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    const list = document.getElementById('hofList');
    if (!list) return;

    const shown = document.getElementById('hofShown');
    const pagination = document.getElementById('hofPagination');

    const searchInput = document.getElementById('hofSearch');
    const rankFilter = document.getElementById('hofRankFilter');
    const yearFilter = document.getElementById('hofYearFilter');
    const categoryFilter = document.getElementById('hofCategoryFilter');
    const featuredFilter = document.getElementById('hofFeaturedFilter');
    const visibilityFilter = document.getElementById('hofVisibilityFilter');
    const sortFilter = document.getElementById('hofSortFilter');
    const resetBtn = document.getElementById('hofResetFilters');

    // Ô sửa
    const overlay = document.getElementById('hofEditOverlay');
    const editForm = document.getElementById('hofEditForm');
    const editContext = document.getElementById('hofEditContext');

    const LIMIT = 20;
    let page = 1;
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
    // Một dòng
    // ---------------------------------------------------------------
    function avatarHtml(row) {
        const name = row.user ? (row.user.displayName || row.user.username) : 'Winner';
        if (row.user && row.user.avatarUrl) {
            return `<img src="${esc(row.user.avatarUrl)}" alt="" class="contest-winner-avatar"
                         data-fallback-icon="🏆" data-fallback-class="contest-winner-avatar contest-winner-avatar-fallback">`;
        }
        return `<span class="contest-winner-avatar contest-winner-avatar-fallback">${esc(name.charAt(0).toUpperCase())}</span>`;
    }

    function actionsHtml(row) {
        const id = esc(row.id);
        const buttons = [];

        // Đã thu hồi -> chỉ còn Restore. Không có nút Delete: đề bài cấm xoá.
        if (row.isRevoked) {
            buttons.push(`<button type="button" class="btn-gold-solid" data-act="restore" data-id="${id}">Restore</button>`);
            return `<div class="announcement-admin-actions">${buttons.join('')}</div>`;
        }

        buttons.push(`<button type="button" class="btn-gold-outline" data-act="edit" data-id="${id}">Edit</button>`);
        buttons.push(row.isPublic
            ? `<button type="button" class="btn-gold-outline" data-act="hide" data-id="${id}">Hide</button>`
            : `<button type="button" class="btn-gold-solid" data-act="publish" data-id="${id}">Publish</button>`);
        buttons.push(row.isFeatured
            ? `<button type="button" class="btn-gold-outline" data-act="unfeature" data-id="${id}">Unfeature</button>`
            : `<button type="button" class="btn-gold-outline" data-act="feature" data-id="${id}">Feature</button>`);
        buttons.push(`<button type="button" class="btn-danger-outline" data-act="revoke" data-id="${id}">Revoke</button>`);

        return `<div class="announcement-admin-actions">${buttons.join('')}</div>`;
    }

    function rowHtml(row) {
        const statusBadge = row.isRevoked
            ? '<span class="announcement-status announcement-status-rejected">revoked</span>'
            : (row.isPublic
                ? '<span class="announcement-status announcement-status-published">public</span>'
                : '<span class="announcement-status announcement-status-archived">hidden</span>');

        const meta = [];
        meta.push(`Awarded ${esc(shortDate(row.awarded_at))}`);
        if (row.contest) meta.push(`Contest status: ${esc(row.contest.status)}`);
        meta.push(`Order: ${Number(row.displayOrder) || 0}`);
        if (row.isRevoked && row.revokedAt) {
            meta.push(`Revoked ${esc(shortDate(row.revokedAt))}${row.revokedBy ? ` by @${esc(row.revokedBy)}` : ''}`);
        }

        return `
            <article class="announcement-card is-read hof-row" data-id="${esc(row.id)}">
                <div class="announcement-card-head">
                    ${avatarHtml(row)}
                    <div class="announcement-card-identity">
                        <span class="announcement-sender">${esc(row.user ? (row.user.displayName || row.user.username) : 'Unknown winner')}</span>
                        <span class="announcement-role">@${esc(row.user ? row.user.username : 'unknown')}</span>
                    </div>
                    <span class="contest-badge contest-badge-rank-${Number(row.rank)}">${esc(row.rankLabel)}</span>
                    ${statusBadge}
                    ${row.isFeatured ? '<span class="contest-badge contest-badge-featured">featured</span>' : ''}
                </div>

                <h4 class="announcement-card-title">
                    ${row.contest
                        ? `<a href="/contests/detail/${encodeURIComponent(row.contest.id)}">${esc(row.contest.title)}</a>`
                        : '<em>Contest no longer available</em>'}
                </h4>
                <p class="announcement-card-text">
                    ${row.prize ? `<strong>Prize:</strong> ${esc(row.prize)}` : '<em class="text-muted">No prize recorded</em>'}
                    ${row.submission ? ` &nbsp;•&nbsp; Entry: ${esc(row.submission.title)}` : ''}
                </p>
                ${row.story ? `<p class="announcement-card-text">${esc(row.story)}</p>` : ''}
                ${row.isRevoked && row.revokeReason
                    ? `<p class="announcement-card-text"><strong>Revoked because:</strong> ${esc(row.revokeReason)}</p>` : ''}

                <div class="announcement-meta">${meta.map(m => `<span>${m}</span>`).join('')}</div>
                ${actionsHtml(row)}
            </article>`;
    }

    // ---------------------------------------------------------------
    // Nạp dữ liệu
    // ---------------------------------------------------------------
    function buildQuery() {
        const params = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
        if (searchInput.value.trim()) params.set('search', searchInput.value.trim());
        if (rankFilter.value) params.set('rank', rankFilter.value);
        if (yearFilter.value) params.set('year', yearFilter.value);
        if (categoryFilter.value) params.set('category', categoryFilter.value);
        if (featuredFilter.value) params.set('featured', featuredFilter.value);
        if (visibilityFilter.value) params.set('visibility', visibilityFilter.value);
        if (sortFilter.value) params.set('sort', sortFilter.value);
        return params.toString();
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
        list.innerHTML = emptyState('fa-hourglass', 'Loading Hall of Fame…');
        try {
            const res = await fetch(`/api/v1/hall-of-fame/admin?${buildQuery()}`, { credentials: 'same-origin' });
            const data = await res.json();

            if (!res.ok || !data.success) {
                list.innerHTML = emptyState('fa-circle-xmark', 'Could not load the Hall of Fame', data.message || '');
                return;
            }
            shown.textContent = `${data.rows.length} of ${data.count}`;
            list.innerHTML = data.rows.length
                ? data.rows.map(rowHtml).join('')
                : emptyState('fa-trophy', 'No winners match these filters',
                    'Winners appear here once they are selected in Contest Detail → Winners.');
            renderPagination(data.count);
        } catch (_) {
            list.innerHTML = emptyState('fa-circle-xmark', 'Could not load the Hall of Fame');
        }
    }

    async function loadSummary() {
        try {
            const res = await fetch('/api/v1/hall-of-fame/admin/summary', { credentials: 'same-origin' });
            const data = await res.json();
            if (!res.ok || !data.success) return;
            const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
            set('hofTotal', data.data.total);
            set('hofActive', data.data.active);
            set('hofFeatured', data.data.featured);
            set('hofHidden', data.data.hidden);
            set('hofRevoked', data.data.revoked);
        } catch (_) { /* thẻ giữ dấu '—' */ }
    }

    async function refresh() {
        await Promise.all([loadList(), loadSummary()]);
    }

    // ---------------------------------------------------------------
    // Thao tác
    // ---------------------------------------------------------------
    async function callAction(id, action, body) {
        const res = await fetch(`/api/v1/hall-of-fame/${encodeURIComponent(id)}/${action}`, {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body || {})
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.success) {
            AppNotify.show({ type: 'error', title: 'Action failed', message: data.message || 'Could not complete the action.' });
            return;
        }
        AppNotify.show({ type: 'success', title: 'Done', message: data.message });
        await refresh();
    }

    // ---------------------------------------------------------------
    // Ô sửa
    // ---------------------------------------------------------------
    // Dùng đúng cơ chế hiển thị của .app-modal-overlay có sẵn (class 'active'),
    // không tự bịa cách bật/tắt thứ hai.
    function closeEditor() { overlay.classList.remove('active'); }
    const editorIsOpen = () => overlay.classList.contains('active');

    async function openEditor(id) {
        const res = await fetch(`/api/v1/hall-of-fame/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.success) {
            AppNotify.show({ type: 'error', title: 'Could not open', message: data.message || 'Entry not found.' });
            return;
        }
        const row = data.data;

        // Chỉ đọc - nói rõ những gì phải sửa ở Contest Detail.
        editContext.innerHTML = `
            <div class="info-row">
                <span class="info-label">Contest</span>
                <span class="info-value">${esc(row.contest ? row.contest.title : 'unavailable')}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Winner</span>
                <span class="info-value">@${esc(row.user ? row.user.username : 'unknown')}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Rank</span>
                <span class="info-value">${esc(row.rankLabel)}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Entry</span>
                <span class="info-value">${esc(row.submission ? row.submission.title : 'unavailable')}</span>
            </div>
            <div class="info-row">
                <span class="info-label"></span>
                <span class="info-value text-muted text-sm">
                    Contest, winner, rank and entry are changed in
                    Contest Detail → Winners, not here.
                </span>
            </div>`;

        document.getElementById('hofEditId').value = row.id;
        document.getElementById('hofEditPrize').value = row.prize || '';
        document.getElementById('hofEditAwardDescription').value = row.awardDescription || '';
        document.getElementById('hofEditStory').value = row.story || '';
        document.getElementById('hofEditDisplayImage').value = row.displayImage || '';
        document.getElementById('hofEditDisplayOrder').value = Number(row.displayOrder) || 0;
        document.getElementById('hofEditFeatured').checked = !!row.isFeatured;
        document.getElementById('hofEditPublic').checked = !!row.isPublic;
        document.getElementById('hofEditSendEmail').checked = false;

        overlay.classList.add('active');
    }

    editForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const id = document.getElementById('hofEditId').value;

        const payload = {
            prize: document.getElementById('hofEditPrize').value,
            award_description: document.getElementById('hofEditAwardDescription').value,
            story: document.getElementById('hofEditStory').value,
            display_image: document.getElementById('hofEditDisplayImage').value,
            display_order: document.getElementById('hofEditDisplayOrder').value,
            is_featured: document.getElementById('hofEditFeatured').checked,
            is_public: document.getElementById('hofEditPublic').checked,
            sendEmail: document.getElementById('hofEditSendEmail').checked
        };

        const res = await fetch(`/api/v1/hall-of-fame/${encodeURIComponent(id)}`, {
            method: 'PUT',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.success) {
            AppNotify.show({ type: 'error', title: 'Not saved', message: data.message || 'Could not save the entry.' });
            return;
        }
        closeEditor();
        AppNotify.show({ type: 'success', title: 'Saved', message: data.message });
        await refresh();
    });

    document.getElementById('hofEditCancel').addEventListener('click', closeEditor);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeEditor(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && editorIsOpen()) closeEditor(); });

    // ---------------------------------------------------------------
    // Sự kiện
    // ---------------------------------------------------------------
    list.addEventListener('click', (event) => {
        const button = event.target.closest('[data-act]');
        if (!button) return;
        const { act, id } = button.dataset;

        if (act === 'edit') { openEditor(id); return; }

        // Thu hồi ảnh hưởng tới người thật -> hỏi lý do rồi mới xác nhận. Bấm
        // Cancel ở ô lý do "(optional)" nghĩa là KHÔNG nêu lý do, không phải
        // huỷ cả thao tác.
        if (act === 'revoke') {
            const reason = prompt('Reason for revoking (optional) — it is sent to the winner:');
            AppNotify.show({
                type: 'confirm',
                title: 'Revoke award',
                message: 'The winner keeps their place in the contest history, but the award is hidden from the Hall of Fame and they are notified.',
                confirmText: 'Revoke',
                cancelText: 'Cancel',
                onConfirm: () => callAction(id, 'revoke', { reason: reason === null ? '' : reason })
            });
            return;
        }

        callAction(id, act);
    });

    pagination.addEventListener('click', (event) => {
        const button = event.target.closest('[data-page]');
        if (!button) return;
        page = parseInt(button.dataset.page, 10) || 1;
        loadList();
    });

    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { page = 1; loadList(); }, 300);
    });

    [rankFilter, yearFilter, categoryFilter, featuredFilter, visibilityFilter, sortFilter]
        .forEach(el => el.addEventListener('change', () => { page = 1; loadList(); }));

    resetBtn.addEventListener('click', () => {
        searchInput.value = '';
        [rankFilter, yearFilter, categoryFilter, featuredFilter, visibilityFilter].forEach(el => { el.value = ''; });
        sortFilter.value = 'showcase';
        page = 1;
        loadList();
    });

    refresh();
})();
