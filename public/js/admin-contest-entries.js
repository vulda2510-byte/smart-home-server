// public/js/admin-contest-entries.js
// Trang Quản lý bài dự thi (khu Profile/Administration).
// Gọi /api/v1/contest-entries/admin - endpoint tự chặn nếu người gọi không phải
// admin, nên ở client không có bất kỳ kiểm tra quyền nào.
//
// Cấu trúc bám đúng admin-recipes.js / admin-tips.js: cùng state, cùng markup
// .empty-state, cùng .admin-pagination, cùng cách sửa nhanh qua API chung.

document.addEventListener('DOMContentLoaded', () => {
    const listEl = document.getElementById('adminEntriesList');
    if (!listEl) return;

    const paginationEl = document.getElementById('adminEntryPagination');
    const state = {
        search: '', status: '', contest_title: '', sort: 'newest', page: 1, limit: 10
    };

    function emptyState(icon, title, text = '') {
        return `<div class="empty-state">
            <i class="fa-regular ${icon} empty-state-icon"></i>
            <p class="empty-state-title">${escapeHtml(title)}</p>
            ${text ? `<p class="empty-state-text">${escapeHtml(text)}</p>` : ''}
        </div>`;
    }

    async function load() {
        listEl.innerHTML = emptyState('fa-hourglass', 'Loading entries…');

        const params = new URLSearchParams();
        Object.entries(state).forEach(([k, v]) => {
            if (v !== '' && v !== undefined && v !== null) params.set(k, v);
        });

        try {
            const response = await fetch(`/api/v1/contest-entries/admin?${params.toString()}`, {
                credentials: 'same-origin'
            });
            const result = await response.json();

            if (!response.ok || !result.success) {
                listEl.innerHTML = emptyState('fa-circle-xmark', 'Could not load entries', result.message || '');
                if (paginationEl) paginationEl.innerHTML = '';
                return;
            }

            document.getElementById('entryStatTotal').textContent = result.total;
            document.getElementById('entryStatShown').textContent = result.data.length;
            render(result.data);
            renderPagination(Math.ceil(result.total / state.limit));
        } catch (error) {
            console.error('Error loading admin entries:', error);
            listEl.innerHTML = emptyState('fa-plug-circle-xmark', 'Connection error', 'Please try again.');
        }
    }

    function render(entries) {
        if (!entries.length) {
            const filtered = !!(state.search || state.status || state.contest_title);
            listEl.innerHTML = filtered
                ? emptyState('fa-face-frown', 'No entries match these filters', 'Try clearing the search box or resetting the filters.')
                : emptyState('fa-star', 'No entries yet', 'Entries submitted to contests will appear here.');
            if (paginationEl) paginationEl.innerHTML = '';
            return;
        }

        listEl.innerHTML = entries.map(e => {
            const author = e.user ? e.user.username : 'unknown';
            const contest = e.contest ? e.contest.title : 'Unknown contest';
            const created = formatShortDate(e.created_at);

            const thumb = e.image_url
                ? `<img src="${escapeHtml(e.image_url)}" alt="" loading="lazy"
                        data-fallback-icon="🍽️" data-fallback-class="media-fallback">`
                : '<span class="media-fallback" aria-label="No photo">🍽️</span>';

            // Nút duyệt chỉ hiện đúng hành động còn nghĩa với trạng thái hiện tại.
            const approveBtn = e.status !== 'approved'
                ? '<button type="button" class="btn-toggle-featured btn-approve-entry">✓ Approve</button>' : '';
            const rejectBtn = e.status !== 'rejected'
                ? '<button type="button" class="btn-view btn-reject-entry">✕ Reject</button>' : '';
            const pendingBtn = e.status !== 'pending'
                ? '<button type="button" class="btn-view btn-pending-entry">↺ Reset to pending</button>' : '';

            return `
                <div class="admin-recipe-row" data-entry-id="${escapeHtml(e.id)}">
                    <div class="admin-tip-row">
                        <a class="admin-tip-thumb" href="/contests/entries/detail/${escapeHtml(e.id)}">${thumb}</a>
                        <div class="admin-tip-main">
                            <div class="admin-recipe-head">
                                <div>
                                    <h4 class="admin-recipe-title">
                                        <a href="/contests/entries/detail/${escapeHtml(e.id)}">${escapeHtml(e.title)}</a>
                                    </h4>
                                    <p class="admin-recipe-meta">
                                        by @${escapeHtml(author)} &nbsp;•&nbsp; ${escapeHtml(contest)}
                                        ${created ? `&nbsp;•&nbsp; ${created}` : ''}
                                        ${e.image_url ? '' : '&nbsp;•&nbsp; <em>no photo</em>'}
                                    </p>
                                </div>
                                <div class="admin-recipe-flags">
                                    <span class="contest-badge contest-badge-${escapeHtml(e.status)}">${escapeHtml(e.status)}</span>
                                </div>
                            </div>
                            <p class="admin-tip-excerpt">${escapeHtml(e.excerpt || '')}</p>
                        </div>
                    </div>
                    <div class="admin-recipe-actions">
                        <a href="/contests/entries/detail/${escapeHtml(e.id)}" class="btn-view">View</a>
                        ${approveBtn}
                        ${rejectBtn}
                        ${pendingBtn}
                        <button type="button" class="btn-danger-outline btn-delete-entry">Delete</button>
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

    // Duyệt / từ chối đi qua đúng endpoint chuyên trách của service.
    async function setStatus(entryId, status, control) {
        control.disabled = true;
        try {
            const response = await fetch(`/api/v1/contest-entries/${entryId}/status`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ status })
            });
            const result = await response.json();
            if (response.ok && result.success) { load(); return; }
            alert(result.message || 'Could not update the entry.');
        } catch (error) {
            console.error('Error updating entry status:', error);
            alert('Connection error. Please try again.');
        }
        control.disabled = false;
    }

    listEl.addEventListener('click', async (e) => {
        const row = e.target.closest('.admin-recipe-row');
        if (!row) return;
        const entryId = row.dataset.entryId;

        if (e.target.classList.contains('btn-approve-entry')) {
            await setStatus(entryId, 'approved', e.target); return;
        }
        if (e.target.classList.contains('btn-reject-entry')) {
            await setStatus(entryId, 'rejected', e.target); return;
        }
        if (e.target.classList.contains('btn-pending-entry')) {
            await setStatus(entryId, 'pending', e.target); return;
        }

        if (e.target.classList.contains('btn-delete-entry')) {
            const trigger = e.target;
            if (trigger.disabled) return;
            trigger.disabled = true;
            const confirmed = await window.LifecycleUI.confirmAction({
                title: 'Delete this entry?',
                lead: 'This entry will be moved to Trash and removed from the contest.',
                detail: 'It is not permanently deleted immediately - it can still be restored afterwards.',
                confirmLabel: 'Delete entry',
                danger: true
            });
            if (!confirmed) { trigger.disabled = false; return; }
            try {
                const response = await fetch(`/api/v1/contest-entries/${entryId}`, {
                    method: 'DELETE',
                    credentials: 'same-origin'
                });
                if (response.status === 204) { load(); return; }
                const result = await response.json().catch(() => ({}));
                alert(result.message || 'Could not delete the entry.');
            } catch (error) {
                console.error('Error deleting entry:', error);
                alert('Connection error. Please try again.');
            }
            e.target.disabled = false;
        }
    });

    // --- Bộ lọc ---
    let searchTimer;
    document.getElementById('adminEntrySearchInput')?.addEventListener('input', (e) => {
        clearTimeout(searchTimer);
        state.search = e.target.value.trim();
        state.page = 1;
        searchTimer = setTimeout(load, 400);
    });

    let contestTimer;
    document.getElementById('adminEntryContestFilter')?.addEventListener('input', (e) => {
        clearTimeout(contestTimer);
        state.contest_title = e.target.value.trim();
        state.page = 1;
        contestTimer = setTimeout(load, 400);
    });

    const bind = (id, key) => document.getElementById(id)?.addEventListener('change', (e) => {
        state[key] = e.target.value;
        state.page = 1;
        load();
    });
    bind('adminEntryStatusFilter', 'status');
    bind('adminEntrySortFilter', 'sort');

    document.getElementById('adminEntryResetFilters')?.addEventListener('click', () => {
        Object.assign(state, { search: '', status: '', contest_title: '', sort: 'newest', page: 1 });
        document.getElementById('adminEntrySearchInput').value = '';
        document.getElementById('adminEntryContestFilter').value = '';
        document.getElementById('adminEntryStatusFilter').value = '';
        document.getElementById('adminEntrySortFilter').value = 'newest';
        load();
    });

    load();
});
