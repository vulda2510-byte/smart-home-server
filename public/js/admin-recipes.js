// public/js/admin-recipes.js
// Trang Quản lý công thức (nằm trong khu Profile/Administration).
// Gọi /api/v1/recipes/admin - endpoint tự chặn nếu người gọi không phải admin,
// nên ở client không có bất kỳ kiểm tra quyền nào.

document.addEventListener('DOMContentLoaded', () => {
    const listEl = document.getElementById('adminRecipesList');
    if (!listEl) return;

    const paginationEl = document.getElementById('adminPagination');
    const state = {
        search: '', status: '', required_plan_id: '', category: '',
        difficulty: '', sort: 'newest', page: 1, limit: 10
    };

    // Các gói trả phí, dùng để dựng ô chọn cấp truy cập trên từng dòng.
    let tierOptions = [];
    try { tierOptions = JSON.parse(document.getElementById('tierOptionsData')?.textContent || '[]'); }
    catch { tierOptions = []; }
    const paidTiers = tierOptions.filter(t => Number(t.price) > 0);

    // Trạng thái xuất bản (draft / published) do server đưa xuống - client
    // KHÔNG ghi cứng danh sách này. Giống hệt cách admin-tips.js làm.
    let statusOptions = [];
    try { statusOptions = JSON.parse(document.getElementById('recipeStatusOptionsData')?.textContent || '[]'); }
    catch { statusOptions = []; }

    // Dùng đúng markup .empty-state của Profile cho mọi trạng thái rỗng.
    function emptyState(icon, title, text = '') {
        return `<div class="empty-state">
            <i class="fa-regular ${icon} empty-state-icon"></i>
            <p class="empty-state-title">${escapeHtml(title)}</p>
            ${text ? `<p class="empty-state-text">${escapeHtml(text)}</p>` : ''}
        </div>`;
    }

    async function load() {
        listEl.innerHTML = emptyState('fa-hourglass', 'Loading recipes…');

        const params = new URLSearchParams();
        Object.entries(state).forEach(([k, v]) => {
            if (v !== '' && v !== undefined && v !== null) params.set(k, v);
        });

        try {
            const response = await fetch(`/api/v1/recipes/admin?${params.toString()}`, { credentials: 'same-origin' });
            const result = await response.json();

            if (!response.ok || !result.success) {
                listEl.innerHTML = emptyState('fa-circle-xmark', 'Could not load recipes', result.message || '');
                if (paginationEl) paginationEl.innerHTML = '';
                return;
            }

            document.getElementById('statTotal').textContent = result.total;
            document.getElementById('statShown').textContent = result.data.length;
            render(result.data);
            renderPagination(Math.ceil(result.total / state.limit));
        } catch (error) {
            console.error('Error loading admin recipes:', error);
            listEl.innerHTML = emptyState('fa-plug-circle-xmark', 'Connection error', 'Please try again.');
        }
    }

    function render(recipes) {
        if (!recipes.length) {
            const filtered = !!(state.search || state.status || state.required_plan_id || state.category || state.difficulty);
            listEl.innerHTML = filtered
                ? emptyState('fa-face-frown', 'No recipes match these filters', 'Try clearing the search box or resetting the filters.')
                : emptyState('fa-file-lines', 'No recipes yet', 'Use “New Recipe” to publish the first one.');
            if (paginationEl) paginationEl.innerHTML = '';
            return;
        }

        listEl.innerHTML = recipes.map(r => {
            const author = r.author ? r.author.username : 'unknown';
            const categories = (r.categories || []).map(c => escapeHtml(c.name)).join(', ') || 'Uncategorised';

            // Huy hiệu cấp gói dùng chung class .tier-badge với trang công khai.
            const tierKey = r.tierKey || 'free';
            const tierClass = tierKey === 'free' ? 'tier-badge-free'
                : (tierKey === 'premium' ? 'tier-badge-premium' : 'tier-badge-vip');
            const tierBadge = `<span class="tier-badge ${tierClass}">${escapeHtml(r.tierName || 'Free')}</span>`;

            const tierSelect = `
                <select class="select-tier" aria-label="Access level">
                    <option value="" ${r.required_plan_id ? '' : 'selected'}>Free — anyone</option>
                    ${paidTiers.map(t => `
                        <option value="${t.id}" ${String(r.required_plan_id) === String(t.id) ? 'selected' : ''}>
                            ${escapeHtml(t.name)} and above
                        </option>
                    `).join('')}
                </select>
            `;

            // Đổi thẳng Draft <-> Published từ danh sách quản trị, đúng bộ điều
            // khiển mà Tips và Contests đã có. Dùng lại kiểu dáng .select-tier;
            // .select-recipe-status chỉ là móc cho JS.
            const statusSelect = `
                <select class="select-tier select-recipe-status" aria-label="Publish status">
                    ${statusOptions.map(st => `
                        <option value="${escapeHtml(st)}" ${r.status === st ? 'selected' : ''}>
                            ${escapeHtml(st)}
                        </option>
                    `).join('')}
                </select>
            `;

            return `
                <div class="admin-recipe-row" data-recipe-id="${escapeHtml(r.id)}">
                    <div class="admin-recipe-head">
                        <div>
                            <h4 class="admin-recipe-title">
                                <a href="/recipes/detail/${escapeHtml(r.id)}">${escapeHtml(r.title)}</a>
                            </h4>
                            <p class="admin-recipe-meta">
                                by @${escapeHtml(author)} &nbsp;•&nbsp; ${categories}
                                &nbsp;•&nbsp; ${escapeHtml(r.difficulty || 'No difficulty')}
                            </p>
                        </div>
                        <div class="admin-recipe-flags">
                            <span class="recipe-status status-${escapeHtml((r.status || 'draft').toLowerCase())}">${escapeHtml(r.status || 'draft')}</span>
                            ${tierBadge}
                        </div>
                    </div>
                    <div class="admin-recipe-actions">
                        <a href="/recipes/detail/${escapeHtml(r.id)}" class="btn-view">View</a>
                        <a href="/recipes/${escapeHtml(r.id)}/edit" class="btn-view">Edit</a>
                        ${statusSelect}
                        ${tierSelect}
                        <button type="button" class="btn-toggle-featured ${r.is_featured ? 'is-on' : ''}"
                                data-featured="${!!r.is_featured}">
                            ${r.is_featured ? '★ Featured' : '☆ Feature'}
                        </button>
                        <button type="button" class="btn-danger-outline btn-delete-recipe">Delete</button>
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

    // Gọi PUT /api/v1/recipes/:id cho MỌI thao tác sửa nhanh, dùng lại đúng
    // endpoint mà form Sửa đang dùng - không có nhánh logic riêng cho admin.
    async function patchRecipe(recipeId, body, control) {
        control.disabled = true;
        try {
            const response = await fetch(`/api/v1/recipes/${recipeId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify(body)
            });
            const result = await response.json();
            if (response.ok && result.success) { load(); return; }
            alert(result.message || 'Could not update the recipe.');
        } catch (error) {
            console.error('Error updating recipe:', error);
            alert('Connection error. Please try again.');
        }
        control.disabled = false;
    }

    listEl.addEventListener('click', async (e) => {
        const row = e.target.closest('.admin-recipe-row');
        if (!row) return;
        const recipeId = row.dataset.recipeId;

        if (e.target.classList.contains('btn-toggle-featured')) {
            await patchRecipe(recipeId, { is_featured: e.target.dataset.featured !== 'true' }, e.target);
            return;
        }

        if (e.target.classList.contains('btn-delete-recipe')) {
            const trigger = e.target;
            if (trigger.disabled) return;
            trigger.disabled = true;
            const confirmed = await window.LifecycleUI.confirmAction({
                title: 'Delete this recipe?',
                lead: 'This recipe will be moved to Trash and removed from public view.',
                detail: 'It is not permanently deleted immediately - it can still be restored afterwards.',
                confirmLabel: 'Delete recipe',
                danger: true
            });
            if (!confirmed) { trigger.disabled = false; return; }
            try {
                const response = await fetch(`/api/v1/recipes/${recipeId}`, {
                    method: 'DELETE',
                    credentials: 'same-origin'
                });
                if (response.status === 204) { load(); return; }
                const result = await response.json().catch(() => ({}));
                alert(result.message || 'Could not delete the recipe.');
            } catch (error) {
                console.error('Error deleting recipe:', error);
                alert('Connection error. Please try again.');
            }
            e.target.disabled = false;
        }
    });

    listEl.addEventListener('change', (e) => {
        const recipeId = e.target.closest('.admin-recipe-row')?.dataset.recipeId;
        if (!recipeId) return;

        // Ô trạng thái dùng CHUNG class .select-tier để có cùng kiểu dáng, nên
        // phải xét nó TRƯỚC, nếu không nhánh cấp gói bên dưới sẽ nuốt mất sự
        // kiện và gửi nhầm required_plan_id = 'draft'.
        if (e.target.classList.contains('select-recipe-status')) {
            patchRecipe(recipeId, { status: e.target.value }, e.target);
            return;
        }

        if (!e.target.classList.contains('select-tier')) return;
        patchRecipe(recipeId, { required_plan_id: e.target.value === '' ? null : e.target.value }, e.target);
    });

    // --- Bộ lọc ---
    let searchTimer;
    document.getElementById('adminSearchInput')?.addEventListener('input', (e) => {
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
    bind('adminStatusFilter', 'status');
    bind('adminTierFilter', 'required_plan_id');
    bind('adminCategoryFilter', 'category');
    bind('adminDifficultyFilter', 'difficulty');
    bind('adminSortFilter', 'sort');

    document.getElementById('adminResetFilters')?.addEventListener('click', () => {
        Object.assign(state, {
            search: '', status: '', required_plan_id: '', category: '',
            difficulty: '', sort: 'newest', page: 1
        });
        document.getElementById('adminSearchInput').value = '';
        ['adminStatusFilter', 'adminTierFilter', 'adminCategoryFilter', 'adminDifficultyFilter'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        const sortEl = document.getElementById('adminSortFilter');
        if (sortEl) sortEl.value = 'newest';
        load();
    });

    load();
});
