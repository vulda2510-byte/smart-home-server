// public/js/admin-tips.js
// Trang Quản lý mẹo nấu ăn (nằm trong khu Profile/Administration).
// Gọi /api/v1/tips/admin - endpoint tự chặn nếu người gọi không phải admin,
// nên ở client không có bất kỳ kiểm tra quyền nào.
//
// Cấu trúc bám đúng admin-recipes.js: cùng state, cùng markup .empty-state,
// cùng .admin-pagination, cùng cách sửa nhanh bằng PUT tới API chung.

document.addEventListener('DOMContentLoaded', () => {
    const listEl = document.getElementById('adminTipsList');
    if (!listEl) return;

    const paginationEl = document.getElementById('adminTipPagination');
    const state = {
        search: '', status: '', featured: '', category: '',
        sort: 'newest', page: 1, limit: 10
    };

    // Danh sách trạng thái cho ô đổi nhanh trên từng dòng.
    let statusOptions = [];
    try { statusOptions = JSON.parse(document.getElementById('tipStatusOptionsData')?.textContent || '[]'); }
    catch { statusOptions = []; }

    function emptyState(icon, title, text = '') {
        return `<div class="empty-state">
            <i class="fa-regular ${icon} empty-state-icon"></i>
            <p class="empty-state-title">${escapeHtml(title)}</p>
            ${text ? `<p class="empty-state-text">${escapeHtml(text)}</p>` : ''}
        </div>`;
    }

    async function load() {
        listEl.innerHTML = emptyState('fa-hourglass', 'Loading tips…');

        const params = new URLSearchParams();
        Object.entries(state).forEach(([k, v]) => {
            if (v !== '' && v !== undefined && v !== null) params.set(k, v);
        });

        try {
            const response = await fetch(`/api/v1/tips/admin?${params.toString()}`, { credentials: 'same-origin' });
            const result = await response.json();

            if (!response.ok || !result.success) {
                listEl.innerHTML = emptyState('fa-circle-xmark', 'Could not load tips', result.message || '');
                if (paginationEl) paginationEl.innerHTML = '';
                return;
            }

            document.getElementById('tipStatTotal').textContent = result.total;
            document.getElementById('tipStatShown').textContent = result.data.length;
            render(result.data);
            renderPagination(Math.ceil(result.total / state.limit));
        } catch (error) {
            console.error('Error loading admin tips:', error);
            listEl.innerHTML = emptyState('fa-plug-circle-xmark', 'Connection error', 'Please try again.');
        }
    }

    function render(tips) {
        if (!tips.length) {
            const filtered = !!(state.search || state.status || state.featured || state.category);
            listEl.innerHTML = filtered
                ? emptyState('fa-face-frown', 'No tips match these filters', 'Try clearing the search box or resetting the filters.')
                : emptyState('fa-lightbulb', 'No tips yet', 'Use “New Tip” to publish the first one.');
            if (paginationEl) paginationEl.innerHTML = '';
            return;
        }

        listEl.innerHTML = tips.map(t => {
            const author = t.author ? t.author.username : 'unknown';
            const categories = (t.categories || []).map(c => escapeHtml(c.name)).join(', ') || 'Uncategorised';
            const created = formatShortDate(t.created_at);

            const badges = [
                t.is_featured ? '<span class="tip-badge tip-badge-featured">Featured</span>' : '',
                t.isLatest ? '<span class="tip-badge tip-badge-latest">New</span>' : ''
            ].join('');

            // Ảnh thu nhỏ: trước đây trang quản trị hoàn toàn không hiển thị ảnh,
            // nên admin không thể biết tip nào thiếu ảnh hay có ảnh hỏng.
            const thumb = t.thumbnail_url
                ? `<img src="${escapeHtml(t.thumbnail_url)}" alt="" loading="lazy"
                        data-fallback-icon="💡" data-fallback-class="media-fallback">`
                : '<span class="media-fallback" aria-label="No image">💡</span>';

            // .select-tier là ô chọn chuẩn của khu Quản trị (admin.css) - dùng lại
            // nguyên vẹn để trông giống ô "Access level" bên Recipe Management;
            // .select-tip-status chỉ là móc cho JS.
            const statusSelect = `
                <select class="select-tier select-tip-status" aria-label="Status">
                    ${statusOptions.map(st => `
                        <option value="${escapeHtml(st)}" ${t.status === st ? 'selected' : ''}>${escapeHtml(st)}</option>
                    `).join('')}
                </select>
            `;

            return `
                <div class="admin-recipe-row" data-tip-id="${escapeHtml(t.id)}">
                    <div class="admin-tip-row">
                        <a class="admin-tip-thumb" href="/tips/detail/${escapeHtml(t.id)}">${thumb}</a>
                        <div class="admin-tip-main">
                            <div class="admin-recipe-head">
                                <div>
                                    <h4 class="admin-recipe-title">
                                        <a href="/tips/detail/${escapeHtml(t.id)}">${escapeHtml(t.title)}</a>
                                    </h4>
                                    <p class="admin-recipe-meta">
                                        by @${escapeHtml(author)} &nbsp;•&nbsp; ${categories}
                                        ${created ? `&nbsp;•&nbsp; ${created}` : ''}
                                        ${t.thumbnail_url ? '' : '&nbsp;•&nbsp; <em>no image</em>'}
                                    </p>
                                </div>
                                <div class="admin-recipe-flags">
                                    <span class="recipe-status status-${escapeHtml((t.status || 'draft').toLowerCase())}">${escapeHtml(t.status || 'draft')}</span>
                                    ${badges}
                                </div>
                            </div>
                            <p class="admin-tip-excerpt">${escapeHtml(t.excerpt || '')}</p>
                        </div>
                    </div>
                    <div class="admin-recipe-actions">
                        <a href="/tips/detail/${escapeHtml(t.id)}" class="btn-view">View</a>
                        <a href="/tips/${escapeHtml(t.id)}/edit" class="btn-view">Edit</a>
                        ${statusSelect}
                        <button type="button" class="btn-toggle-featured ${t.is_featured ? 'is-on' : ''}"
                                data-featured="${!!t.is_featured}">
                            ${t.is_featured ? '★ Featured' : '☆ Feature'}
                        </button>
                        <button type="button" class="btn-danger-outline btn-delete-tip">Delete</button>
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

    // Mọi thao tác sửa nhanh đều gọi PUT /api/v1/tips/:id - đúng endpoint mà
    // form Sửa dùng, không có nhánh logic riêng cho admin.
    async function patchTip(tipId, body, control) {
        control.disabled = true;
        try {
            const response = await fetch(`/api/v1/tips/${tipId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify(body)
            });
            const result = await response.json();
            if (response.ok && result.success) { load(); return; }
            alert(result.message || 'Could not update the tip.');
        } catch (error) {
            console.error('Error updating tip:', error);
            alert('Connection error. Please try again.');
        }
        control.disabled = false;
    }

    listEl.addEventListener('click', async (e) => {
        const row = e.target.closest('.admin-recipe-row');
        if (!row) return;
        const tipId = row.dataset.tipId;

        if (e.target.classList.contains('btn-toggle-featured')) {
            await patchTip(tipId, { is_featured: e.target.dataset.featured !== 'true' }, e.target);
            return;
        }

        if (e.target.classList.contains('btn-delete-tip')) {
            const trigger = e.target;
            if (trigger.disabled) return;
            trigger.disabled = true;
            const confirmed = await window.LifecycleUI.confirmAction({
                title: 'Delete this tip?',
                lead: 'This tip will be moved to Trash and removed from public view.',
                detail: 'It is not permanently deleted immediately - it can still be restored afterwards.',
                confirmLabel: 'Delete tip',
                danger: true
            });
            if (!confirmed) { trigger.disabled = false; return; }
            try {
                const response = await fetch(`/api/v1/tips/${tipId}`, {
                    method: 'DELETE',
                    credentials: 'same-origin'
                });
                if (response.status === 204) { load(); return; }
                const result = await response.json().catch(() => ({}));
                alert(result.message || 'Could not delete the tip.');
            } catch (error) {
                console.error('Error deleting tip:', error);
                alert('Connection error. Please try again.');
            }
            e.target.disabled = false;
        }
    });

    listEl.addEventListener('change', (e) => {
        if (!e.target.classList.contains('select-tip-status')) return;
        const tipId = e.target.closest('.admin-recipe-row')?.dataset.tipId;
        if (!tipId) return;
        patchTip(tipId, { status: e.target.value }, e.target);
    });

    // --- Bộ lọc ---
    let searchTimer;
    document.getElementById('adminTipSearchInput')?.addEventListener('input', (e) => {
        clearTimeout(searchTimer);
        state.search = e.target.value.trim();
        state.page = 1;
        searchTimer = setTimeout(load, 400);
    });

    const bind = (id, key) => document.getElementById(id)?.addEventListener('change', (e) => {
        state[key] = e.target.value;
        state.page = 1;
        load();
    });
    bind('adminTipStatusFilter', 'status');
    bind('adminTipFeaturedFilter', 'featured');
    bind('adminTipCategoryFilter', 'category');
    bind('adminTipSortFilter', 'sort');

    document.getElementById('adminTipResetFilters')?.addEventListener('click', () => {
        Object.assign(state, {
            search: '', status: '', featured: '', category: '', sort: 'newest', page: 1
        });
        document.getElementById('adminTipSearchInput').value = '';
        ['adminTipStatusFilter', 'adminTipFeaturedFilter', 'adminTipCategoryFilter'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        const sortEl = document.getElementById('adminTipSortFilter');
        if (sortEl) sortEl.value = 'newest';
        load();
    });

    load();
});
