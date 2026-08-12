// public/js/admin-contests.js
// Trang Quản lý cuộc thi (nằm trong khu Profile/Administration).
// Gọi /api/v1/contests/admin - endpoint tự chặn nếu người gọi không phải admin,
// nên ở client không có bất kỳ kiểm tra quyền nào.
//
// Cấu trúc bám đúng admin-recipes.js / admin-tips.js: cùng state, cùng markup
// .empty-state, cùng .admin-pagination, cùng cách sửa nhanh bằng PUT tới API
// chung. Phần thêm mới duy nhất là chọn nhiều dòng để thao tác hàng loạt.

document.addEventListener('DOMContentLoaded', () => {
    const listEl = document.getElementById('adminContestsList');
    if (!listEl) return;

    const paginationEl = document.getElementById('adminContestPagination');
    const bulkBar = document.getElementById('adminContestBulkBar');
    const selectedCountEl = document.getElementById('adminContestSelectedCount');

    const state = {
        search: '', publish_status: '', status: '', category: '',
        is_featured: '', is_banned: '', owner: '',
        sort: 'newest', page: 1, limit: 10
    };

    // Tập id đang được chọn. Giữ ngoài DOM để chuyển trang không mất lựa chọn.
    const selected = new Set();

    const readJson = (id) => {
        try { return JSON.parse(document.getElementById(id)?.textContent || '[]'); }
        catch { return []; }
    };
    const publishOptions = readJson('contestPublishStatusData');
    const statusOptions = readJson('contestStatusData');

    function emptyState(icon, title, text = '') {
        return `<div class="empty-state">
            <i class="fa-regular ${icon} empty-state-icon"></i>
            <p class="empty-state-title">${escapeHtml(title)}</p>
            ${text ? `<p class="empty-state-text">${escapeHtml(text)}</p>` : ''}
        </div>`;
    }

    // ---------- Thẻ tóm tắt ----------
    async function loadSummary() {
        try {
            const response = await fetch('/api/v1/contests/admin/summary', { credentials: 'same-origin' });
            const result = await response.json();
            if (!response.ok || !result.success) return;

            const map = {
                ctStatTotal: 'total', ctStatPublished: 'published', ctStatDraft: 'draft',
                ctStatUpcoming: 'upcoming', ctStatRunning: 'running', ctStatClosed: 'closed',
                ctStatBanned: 'banned', ctStatFeatured: 'featured'
            };
            Object.entries(map).forEach(([elId, key]) => {
                const el = document.getElementById(elId);
                if (el) el.textContent = result.data[key] ?? 0;
            });
        } catch (error) {
            console.error('Error loading contest summary:', error);
        }
    }

    // ---------- Danh sách ----------
    async function load() {
        listEl.innerHTML = emptyState('fa-hourglass', 'Loading contests…');

        const params = new URLSearchParams();
        Object.entries(state).forEach(([k, v]) => {
            if (v !== '' && v !== undefined && v !== null) params.set(k, v);
        });

        try {
            const response = await fetch(`/api/v1/contests/admin?${params.toString()}`, {
                credentials: 'same-origin'
            });
            const result = await response.json();

            if (!response.ok || !result.success) {
                listEl.innerHTML = emptyState('fa-circle-xmark', 'Could not load contests', result.message || '');
                if (paginationEl) paginationEl.innerHTML = '';
                return;
            }

            const shown = document.getElementById('ctStatShown');
            if (shown) shown.textContent = `Showing ${result.data.length} of ${result.total}`;

            render(result.data);
            renderPagination(Math.ceil(result.total / state.limit));
            syncSelectionUi();
        } catch (error) {
            console.error('Error loading admin contests:', error);
            listEl.innerHTML = emptyState('fa-plug-circle-xmark', 'Connection error', 'Please try again.');
        }
    }

    function render(contests) {
        if (!contests.length) {
            const filtered = !!(state.search || state.publish_status || state.status
                || state.category || state.is_featured || state.is_banned || state.owner);
            listEl.innerHTML = filtered
                ? emptyState('fa-face-frown', 'No contests match these filters', 'Try clearing the search box or resetting the filters.')
                : emptyState('fa-trophy', 'No contests yet', 'Use “New Contest” to create the first one.');
            if (paginationEl) paginationEl.innerHTML = '';
            return;
        }

        listEl.innerHTML = contests.map(c => {
            const host = c.author ? c.author.username : 'unknown';
            const categories = (c.categories || []).map(x => escapeHtml(x.name)).join(', ') || 'Uncategorised';
            const created = formatShortDate(c.created_at);

            const thumb = c.thumbnail_url
                ? `<img src="${escapeHtml(c.thumbnail_url)}" alt="" loading="lazy"
                        data-fallback-icon="🏆" data-fallback-class="media-fallback">`
                : '<span class="media-fallback" aria-label="No image">🏆</span>';

            const badges = [
                c.is_banned ? '<span class="contest-badge contest-badge-rejected">Banned</span>' : '',
                c.is_featured ? '<span class="contest-badge contest-badge-featured">Featured</span>' : '',
                c.isClosingSoon && !c.isDraft ? '<span class="contest-badge contest-badge-closing">Closing soon</span>' : ''
            ].join('');

            // Hai ô đổi nhanh, cùng kiểu dáng .select-tier của khu Quản trị.
            const publishSelect = `
                <select class="select-tier select-contest-publish" aria-label="Publish status">
                    ${publishOptions.map(ps => `
                        <option value="${escapeHtml(ps)}" ${c.publish_status === ps ? 'selected' : ''}>${escapeHtml(ps)}</option>
                    `).join('')}
                </select>`;

            const statusSelect = `
                <select class="select-tier select-contest-status" aria-label="Contest status">
                    ${statusOptions.map(st => `
                        <option value="${escapeHtml(st)}" ${c.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>
                    `).join('')}
                </select>`;

            const checked = selected.has(c.id) ? 'checked' : '';

            return `
                <div class="admin-recipe-row" data-contest-id="${escapeHtml(c.id)}">
                    <div class="admin-contest-row">
                        <label class="admin-row-check">
                            <input type="checkbox" class="contest-select" ${checked}
                                   aria-label="Select ${escapeHtml(c.title)}">
                        </label>
                        <a class="admin-contest-thumb" href="/admin/contests/${escapeHtml(c.id)}">${thumb}</a>
                        <div class="admin-contest-main">
                            <div class="admin-recipe-head">
                                <div>
                                    <h4 class="admin-recipe-title">
                                        <a href="/admin/contests/${escapeHtml(c.id)}">${escapeHtml(c.title)}</a>
                                    </h4>
                                    <p class="admin-recipe-meta">
                                        by @${escapeHtml(host)} &nbsp;•&nbsp; ${categories}
                                        ${created ? `&nbsp;•&nbsp; ${created}` : ''}
                                        &nbsp;•&nbsp; ${c.entryCount} entr${c.entryCount === 1 ? 'y' : 'ies'}
                                        &nbsp;•&nbsp; ${c.participantCount} participant${c.participantCount === 1 ? '' : 's'}
                                        &nbsp;•&nbsp; ${c.view_count} view${c.view_count === 1 ? '' : 's'}
                                    </p>
                                </div>
                                <div class="admin-recipe-flags">
                                    <span class="recipe-status status-${c.isDraft ? 'draft' : 'published'}">${escapeHtml(c.publish_status || 'draft')}</span>
                                    <span class="contest-badge contest-badge-${escapeHtml(c.status)}">${escapeHtml(c.status)}</span>
                                    ${badges}
                                </div>
                            </div>
                            ${c.is_banned && c.ban_reason
                                ? `<p class="admin-contest-excerpt"><strong>Locked:</strong> ${escapeHtml(c.ban_reason)}</p>`
                                : `<p class="admin-contest-excerpt">${escapeHtml(c.description || '')}</p>`}
                        </div>
                    </div>
                    <div class="admin-recipe-actions">
                        <a href="/admin/contests/${escapeHtml(c.id)}" class="btn-view">View</a>
                        <a href="/contests/${escapeHtml(c.id)}/edit" class="btn-view">Edit</a>
                        ${publishSelect}
                        ${statusSelect}
                        <button type="button" class="btn-toggle-featured ${c.is_featured ? 'is-on' : ''}"
                                data-featured="${!!c.is_featured}">
                            ${c.is_featured ? '★ Featured' : '☆ Feature'}
                        </button>
                        <button type="button" class="btn-danger-outline btn-toggle-ban"
                                data-banned="${!!c.is_banned}">
                            ${c.is_banned ? 'Unban' : 'Ban'}
                        </button>
                        <button type="button" class="btn-danger-outline btn-delete-contest">Delete</button>
                    </div>
                </div>
            `;
        }).join('');
    }

    function renderPagination(totalPages) {
        if (!paginationEl) return;
        if (totalPages <= 1) { paginationEl.innerHTML = ''; return; }

        const buttons = [];
        buttons.push(`<button type="button" class="admin-page-btn" data-page="${state.page - 1}" ${state.page === 1 ? 'disabled' : ''}>Prev</button>`);
        for (let i = 1; i <= totalPages; i++) {
            buttons.push(`<button type="button" class="admin-page-btn ${i === state.page ? 'is-active' : ''}" data-page="${i}">${i}</button>`);
        }
        buttons.push(`<button type="button" class="admin-page-btn" data-page="${state.page + 1}" ${state.page === totalPages ? 'disabled' : ''}>Next</button>`);
        paginationEl.innerHTML = buttons.join('');
    }

    paginationEl?.addEventListener('click', (e) => {
        const btn = e.target.closest('.admin-page-btn');
        if (!btn || btn.disabled) return;
        const page = parseInt(btn.dataset.page, 10);
        if (page && page !== state.page) {
            state.page = page;
            load();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    });

    // ---------- Sửa nhanh trên từng dòng ----------
    // Publish / status / featured đều gọi PUT /api/v1/contests/:id - đúng
    // endpoint mà form Sửa dùng, nên không có nhánh logic riêng cho admin.
    async function patchContest(contestId, body, control) {
        control.disabled = true;
        try {
            const response = await fetch(`/api/v1/contests/${contestId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify(body)
            });
            const result = await response.json();
            if (response.ok && result.success) { refresh(); return; }
            alert(result.message || 'Could not update the contest.');
        } catch (error) {
            console.error('Error updating contest:', error);
            alert('Connection error. Please try again.');
        }
        control.disabled = false;
    }

    // Khoá / mở khoá đi qua endpoint riêng vì nó ghi kèm lý do.
    async function setBan(contestId, banned, control) {
        let reason = null;
        if (banned) {
            /**
             * HAI BƯỚC, VÀ QUYẾT ĐỊNH NẰM Ở BƯỚC ĐẦU.
             *
             * Trước đây chỉ có một hộp prompt hỏi lý do và bấm Cancel/Esc sẽ
             * huỷ LUÔN thao tác khoá mà không báo gì. Lý do được ghi là
             * "(optional)" nên người dùng bấm Cancel để bỏ qua nó, tưởng đã
             * khoá xong, trong khi KHÔNG có yêu cầu nào được gửi đi và dòng đó
             * vẫn hiện nút "Ban" như cũ.
             *
             * Nay: confirm quyết định có khoá hay không; Cancel ở ô lý do chỉ
             * nghĩa là "khoá mà không ghi lý do".
             */
            if (!confirm('Lock this contest? It will be hidden from everyone except administrators.')) return;
            const input = prompt('Reason (optional) — shown on the blocked page:');
            reason = input === null ? '' : input;
        }
        control.disabled = true;
        try {
            const response = await fetch(`/api/v1/contests/${contestId}/ban`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ banned, reason: reason || undefined })
            });
            const result = await response.json();
            if (response.ok && result.success) { refresh(); return; }
            alert(result.message || 'Could not update the contest.');
        } catch (error) {
            console.error('Error banning contest:', error);
            alert('Connection error. Please try again.');
        }
        control.disabled = false;
    }

    listEl.addEventListener('click', async (e) => {
        const row = e.target.closest('.admin-recipe-row');
        if (!row) return;
        const contestId = row.dataset.contestId;

        if (e.target.classList.contains('contest-select')) return; // để handler change lo

        if (e.target.classList.contains('btn-toggle-featured')) {
            await patchContest(contestId, { is_featured: e.target.dataset.featured !== 'true' }, e.target);
            return;
        }

        if (e.target.classList.contains('btn-toggle-ban')) {
            await setBan(contestId, e.target.dataset.banned !== 'true', e.target);
            return;
        }

        if (e.target.classList.contains('btn-delete-contest')) {
            const trigger = e.target;
            if (trigger.disabled) return;
            trigger.disabled = true;
            const confirmed = await window.LifecycleUI.confirmAction({
                title: 'Delete this contest?',
                lead: 'This contest will be moved to Trash and removed from public view.',
                detail: 'Entries already submitted are kept. It is not permanently deleted immediately - it can still be restored afterwards.',
                confirmLabel: 'Delete contest',
                danger: true
            });
            if (!confirmed) { trigger.disabled = false; return; }
            try {
                const response = await fetch(`/api/v1/contests/${contestId}`, {
                    method: 'DELETE',
                    credentials: 'same-origin'
                });
                if (response.status === 204) { selected.delete(contestId); refresh(); return; }
                const result = await response.json().catch(() => ({}));
                alert(result.message || 'Could not delete the contest.');
            } catch (error) {
                console.error('Error deleting contest:', error);
                alert('Connection error. Please try again.');
            }
            e.target.disabled = false;
        }
    });

    listEl.addEventListener('change', (e) => {
        const row = e.target.closest('.admin-recipe-row');
        if (!row) return;
        const contestId = row.dataset.contestId;

        if (e.target.classList.contains('contest-select')) {
            if (e.target.checked) selected.add(contestId);
            else selected.delete(contestId);
            syncSelectionUi();
            return;
        }

        // Ô trạng thái xuất bản phải được xét TRƯỚC ô giai đoạn: cả hai dùng
        // chung class .select-tier để có cùng kiểu dáng.
        if (e.target.classList.contains('select-contest-publish')) {
            patchContest(contestId, { publish_status: e.target.value }, e.target);
            return;
        }
        if (e.target.classList.contains('select-contest-status')) {
            patchContest(contestId, { status: e.target.value }, e.target);
        }
    });

    // ---------- Chọn nhiều & thao tác hàng loạt ----------
    function syncSelectionUi() {
        const count = selected.size;
        if (selectedCountEl) selectedCountEl.textContent = `${count} selected`;
        if (bulkBar) bulkBar.hidden = count === 0;

        const boxes = [...listEl.querySelectorAll('.contest-select')];
        const allOnPage = boxes.length > 0 && boxes.every(b => b.checked);
        ['adminContestSelectAll', 'adminContestSelectAllTop'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.checked = allOnPage;
        });
    }

    function toggleAllOnPage(checked) {
        listEl.querySelectorAll('.admin-recipe-row').forEach(row => {
            const box = row.querySelector('.contest-select');
            if (!box) return;
            box.checked = checked;
            if (checked) selected.add(row.dataset.contestId);
            else selected.delete(row.dataset.contestId);
        });
        syncSelectionUi();
    }

    ['adminContestSelectAll', 'adminContestSelectAllTop'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', (e) => toggleAllOnPage(e.target.checked));
    });

    document.querySelectorAll('.btn-bulk-action').forEach(btn => {
        btn.addEventListener('click', async () => {
            const action = btn.dataset.action;
            const ids = [...selected];
            if (ids.length === 0) return;

            if (!confirm(`Apply “${action}” to ${ids.length} contest${ids.length === 1 ? '' : 's'}?`)) return;

            let reason;
            if (action === 'ban') {
                // Cùng lý do như setBan(): confirm ở trên đã là bước quyết định,
                // nên Cancel ở ô lý do KHÔNG được huỷ cả thao tác.
                const input = prompt('Reason (optional) — shown on the blocked page:');
                reason = input === null ? '' : input;
            }

            btn.disabled = true;
            try {
                const response = await fetch('/api/v1/contests/admin/bulk', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'same-origin',
                    body: JSON.stringify({ action, ids, reason: reason || undefined })
                });
                const result = await response.json();
                if (response.ok && result.success) {
                    const { succeeded, failed } = result.data;
                    if (failed.length > 0) {
                        alert(`${succeeded} updated, ${failed.length} failed:\n`
                            + failed.map(f => `• ${f.message}`).join('\n'));
                    }
                    selected.clear();
                    refresh();
                } else {
                    alert(result.message || 'Bulk action failed.');
                }
            } catch (error) {
                console.error('Error running bulk action:', error);
                alert('Connection error. Please try again.');
            }
            btn.disabled = false;
        });
    });

    // ---------- Bộ lọc ----------
    let searchTimer;
    document.getElementById('adminContestSearchInput')?.addEventListener('input', (e) => {
        clearTimeout(searchTimer);
        state.search = e.target.value.trim();
        state.page = 1;
        searchTimer = setTimeout(load, 400);
    });

    let ownerTimer;
    document.getElementById('adminContestOwnerFilter')?.addEventListener('input', (e) => {
        clearTimeout(ownerTimer);
        state.owner = e.target.value.trim();
        state.page = 1;
        ownerTimer = setTimeout(load, 400);
    });

    const bind = (id, key) => document.getElementById(id)?.addEventListener('change', (e) => {
        state[key] = e.target.value;
        state.page = 1;
        load();
    });
    bind('adminContestPublishFilter', 'publish_status');
    bind('adminContestStatusFilter', 'status');
    bind('adminContestCategoryFilter', 'category');
    bind('adminContestFeaturedFilter', 'is_featured');
    bind('adminContestBannedFilter', 'is_banned');
    bind('adminContestSortFilter', 'sort');

    document.getElementById('adminContestResetFilters')?.addEventListener('click', () => {
        Object.assign(state, {
            search: '', publish_status: '', status: '', category: '',
            is_featured: '', is_banned: '', owner: '', sort: 'newest', page: 1
        });
        ['adminContestSearchInput', 'adminContestOwnerFilter'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        ['adminContestPublishFilter', 'adminContestStatusFilter', 'adminContestCategoryFilter',
         'adminContestFeaturedFilter', 'adminContestBannedFilter'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        const sortEl = document.getElementById('adminContestSortFilter');
        if (sortEl) sortEl.value = 'newest';
        load();
    });

    // Mọi thay đổi đều làm số liệu tóm tắt lệch đi -> nạp lại cả hai.
    function refresh() {
        load();
        loadSummary();
    }

    refresh();
});
