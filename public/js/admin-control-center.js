// public/js/admin-control-center.js
// Admin Control Center (Sprint 9 Part 1). Gọi /api/v1/settings — endpoint tự
// chặn nếu người gọi không phải admin, nên ở client không có kiểm tra quyền.
//
// Cấu trúc bám đúng admin-tips.js: cùng state, cùng .empty-state,
// cùng .admin-pagination, cùng debounce cho ô tìm kiếm.

document.addEventListener('DOMContentLoaded', () => {
    const listEl = document.getElementById('settingsList');
    if (!listEl) return;

    const paginationEl = document.getElementById('settingsPagination');
    const state = { search: '', category: '', scope: '', page: 1, limit: 20 };

    function emptyState(icon, title, text = '') {
        return `<div class="empty-state">
            <i class="fa-regular ${icon} empty-state-icon"></i>
            <p class="empty-state-title">${escapeHtml(title)}</p>
            ${text ? `<p class="empty-state-text">${escapeHtml(text)}</p>` : ''}
        </div>`;
    }

    async function load() {
        listEl.innerHTML = emptyState('fa-hourglass', 'Loading settings…');

        const params = new URLSearchParams();
        Object.entries(state).forEach(([k, v]) => {
            if (v !== '' && v !== undefined && v !== null) params.set(k, v);
        });

        try {
            const response = await fetch(`/api/v1/settings?${params.toString()}`, { credentials: 'same-origin' });
            const result = await response.json();

            if (!response.ok || !result.success) {
                listEl.innerHTML = emptyState('fa-circle-xmark', 'Could not load settings', result.message || '');
                if (paginationEl) paginationEl.innerHTML = '';
                return;
            }

            document.getElementById('settingStatTotal').textContent = result.total;
            document.getElementById('settingStatShown').textContent = result.data.length;
            render(result.data);
            renderPagination(result.totalPages || 1);
        } catch (error) {
            console.error('Error loading settings:', error);
            listEl.innerHTML = emptyState('fa-plug-circle-xmark', 'Connection error', 'Please try again.');
        }
    }

    function render(settings) {
        if (!settings.length) {
            const filtered = !!(state.search || state.category || state.scope);
            listEl.innerHTML = filtered
                ? emptyState('fa-face-frown', 'No settings match these filters', 'Try clearing the search box or resetting the filters.')
                : emptyState('fa-gear', 'No settings yet', 'Settings are added module by module in later sprints.');
            if (paginationEl) paginationEl.innerHTML = '';
            return;
        }

        listEl.innerHTML = settings.map(s => {
            const groupLabel = s.group ? s.group.label : '';
            const categoryLabel = s.group && s.group.category ? s.group.category.label : '';
            // Server la noi DUY NHAT quyet dinh che gia tri (toPublicShape) -
            // khong tu suy doan theo type o day, tranh hai noi cung quyet
            // dinh mot quy tac giong ca lich su bug da gap voi is_internal.
            const displayValue = s.value ?? s.default_value ?? '';

            return `
                <div class="admin-recipe-row" data-setting-key="${escapeHtml(s.key)}" data-is-internal="${s.is_internal ? 'true' : 'false'}">
                    <div class="admin-recipe-head">
                        <div>
                            <h4 class="admin-recipe-title">${escapeHtml(s.label)}</h4>
                            <p class="admin-recipe-meta">
                                <span class="setting-key-code">${escapeHtml(s.key)}</span>
                                &nbsp;•&nbsp; ${escapeHtml(categoryLabel)}${groupLabel ? ` / ${escapeHtml(groupLabel)}` : ''}
                            </p>
                        </div>
                        <div class="admin-recipe-flags">
                            <span class="setting-type-badge">${escapeHtml(s.type)}</span>
                            <span class="setting-type-badge">${escapeHtml(s.scope)}</span>
                            ${s.is_internal ? '<span class="setting-type-badge">internal</span>' : ''}
                        </div>
                    </div>
                    <p class="admin-recipe-meta">Value: <strong>${escapeHtml(String(displayValue))}</strong></p>
                    <div class="admin-recipe-actions">
                        <button type="button" class="btn-view btn-edit-setting" ${s.is_editable ? '' : 'disabled title="Not editable"'}>Edit</button>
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

    // --- Modal sửa nhanh ---
    const modal = document.getElementById('settingEditModal');
    const modalTitle = document.getElementById('settingEditTitle');
    const modalHelp = document.getElementById('settingEditHelp');
    const modalValue = document.getElementById('settingEditValue');
    const modalReason = document.getElementById('settingEditReason');
    let editingKey = null;

    function openModal(key, label, helpText, currentValue, valuePlaceholder) {
        editingKey = key;
        modalTitle.textContent = `Edit: ${label}`;
        modalHelp.textContent = helpText || '';
        modalValue.value = currentValue ?? '';
        modalValue.placeholder = valuePlaceholder || '';
        modalReason.value = '';
        modal.style.display = 'flex';
    }

    function closeModal() {
        modal.style.display = 'none';
        editingKey = null;
    }

    document.getElementById('settingEditCancel')?.addEventListener('click', closeModal);
    modal?.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

    document.getElementById('settingEditSave')?.addEventListener('click', async () => {
        if (!editingKey) return;
        const saveBtn = document.getElementById('settingEditSave');
        saveBtn.disabled = true;
        try {
            const response = await fetch(`/api/v1/settings/${encodeURIComponent(editingKey)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ value: modalValue.value, reason: modalReason.value })
            });
            const result = await response.json();
            if (response.ok && result.success) {
                closeModal();
                load();
                return;
            }
            alert(result.message || 'Could not update the setting.');
        } catch (error) {
            console.error('Error updating setting:', error);
            alert('Connection error. Please try again.');
        }
        saveBtn.disabled = false;
    });

    listEl.addEventListener('click', async (e) => {
        const btn = e.target.closest('.btn-edit-setting');
        if (!btn || btn.disabled) return;
        const row = e.target.closest('.admin-recipe-row');
        const key = row?.dataset.settingKey;
        if (!key) return;

        const label = row.querySelector('.admin-recipe-title')?.textContent || key;

        // Setting noi bo (secret): KHONG goi API de lay gia tri - server chi
        // co the tra ve "********" hoac rong, khong bao gio la gia tri that.
        // Dien san chuoi che vao o nhap se khien Save-khong-sua ghi de len
        // secret that; de trong + placeholder la cach duy nhat an toan.
        if (row.dataset.isInternal === 'true') {
            openModal(key, label, '', '', 'Current value is hidden. Leave blank to keep the existing value.');
            return;
        }

        try {
            const response = await fetch(`/api/v1/settings/${encodeURIComponent(key)}`, { credentials: 'same-origin' });
            const result = await response.json();
            if (!response.ok || !result.success) {
                alert(result.message || 'Could not load the setting.');
                return;
            }
            openModal(key, label, '', result.data.value);
        } catch (error) {
            console.error('Error loading setting:', error);
            alert('Connection error. Please try again.');
        }
    });

    // --- Bộ lọc ---
    let searchTimer;
    document.getElementById('settingSearchInput')?.addEventListener('input', (e) => {
        clearTimeout(searchTimer);
        state.search = e.target.value.trim();
        state.page = 1;
        searchTimer = setTimeout(load, 400);
    });

    document.getElementById('settingCategoryFilter')?.addEventListener('change', (e) => {
        state.category = e.target.value;
        state.page = 1;
        load();
    });

    document.getElementById('settingScopeFilter')?.addEventListener('change', (e) => {
        state.scope = e.target.value;
        state.page = 1;
        load();
    });

    document.getElementById('settingResetFilters')?.addEventListener('click', () => {
        Object.assign(state, { search: '', category: '', scope: '', page: 1 });
        document.getElementById('settingSearchInput').value = '';
        document.getElementById('settingCategoryFilter').value = '';
        document.getElementById('settingScopeFilter').value = '';
        load();
    });

    load();
});
