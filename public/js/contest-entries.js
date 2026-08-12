// public/js/contest-entries.js
// Section "Contest Entries" nhúng trong trang chi tiết cuộc thi.
//
// ĐỘC LẬP với phần bình luận / like của contest-detail.js: trạng thái riêng,
// chỉ đọc các element có tiền tố "entries"/"entry", gọi riêng
// /api/v1/contest-entries. Việc lọc bài chưa duyệt do SERVER làm.

document.addEventListener('DOMContentLoaded', () => {
    const section = document.getElementById('contest-entries');
    if (!section) return;

    const gridContainer = document.getElementById('entriesGridContainer');
    const paginationWrapper = document.getElementById('entriesPaginationWrapper');
    const searchInput = document.getElementById('entrySearchInput');
    const countEl = document.getElementById('entriesCount');
    const enterBtn = document.getElementById('enterContestBtn');

    const contestId = section.dataset.contestId;

    const state = { search: '', page: 1, limit: 8, total: 0 };

    async function fetchEntries() {
        gridContainer.innerHTML =
            '<p class="text-muted text-center w-100" style="grid-column: 1/-1;">Loading entries...</p>';

        const params = new URLSearchParams({
            contest_id: contestId,
            page: state.page,
            limit: state.limit,
            search: state.search
        });

        try {
            const response = await fetch(`/api/v1/contest-entries?${params.toString()}`, {
                credentials: 'same-origin'
            });
            const data = await response.json();

            if (!response.ok || !data.success) {
                renderState('⚠️', 'Could not load entries.',
                    escapeHtml(data.message || 'Please try again in a moment.'));
                return;
            }

            // Nút "Enter this contest" chỉ hiện với người thực sự được nộp bài.
            if (enterBtn && data.access && data.access.canSubmit) enterBtn.hidden = false;

            state.total = data.total || 0;
            if (countEl) {
                countEl.textContent = state.total === 1 ? '1 entry' : `${state.total} entries`;
            }

            if (!Array.isArray(data.data) || data.data.length === 0) {
                renderEmpty();
                return;
            }

            renderGrid(data.data);
            renderPagination(Math.ceil(state.total / state.limit));
        } catch (error) {
            console.error('Error fetching contest entries:', error);
            renderState('⚠️', 'Error connecting to the server.', 'Please try again in a moment.');
        }
    }

    // Trạng thái rỗng / lỗi: dùng lại .recipes-empty của Recipes.
    function renderState(icon, message, hint) {
        gridContainer.innerHTML = `
            <div class="recipes-empty">
                <span class="recipes-empty-icon">${icon}</span>
                <p class="text-muted text-lg">${escapeHtml(message)}</p>
                ${hint ? `<p class="text-muted text-sm mt-10">${hint}</p>` : ''}
            </div>`;
        if (paginationWrapper) paginationWrapper.innerHTML = '';
    }

    function renderEmpty() {
        if (state.search) {
            renderState('🔍', 'No entries match your search.', 'Try a different keyword.');
        } else {
            renderState('🍽️', 'No entries yet.', 'Be the first to enter this contest.');
        }
    }

    function mediaHtml(entry, title) {
        if (!entry.image_url) {
            return '<span class="media-fallback" aria-hidden="true">🍽️</span>';
        }
        return `<img src="${escapeHtml(entry.image_url)}" alt="${title}" loading="lazy"
                     data-fallback-icon="🍽️" data-fallback-class="media-fallback">`;
    }

    function renderGrid(entries) {
        gridContainer.innerHTML = entries.map(e => {
            const title = escapeHtml(e.title);
            const author = escapeHtml(e.user ? e.user.username : 'Anonymous');
            const href = `/contests/entries/detail/${encodeURIComponent(e.id)}`;

            // Chỉ hiện nhãn trạng thái khi bài CHƯA được duyệt - tức là bài của
            // chính người xem hoặc admin đang xem. Bài đã duyệt không cần nhãn.
            const badge = e.status !== 'approved'
                ? `<div class="contest-card-flags">
                       <span class="contest-badge contest-badge-${escapeHtml(e.status)}">${escapeHtml(e.status)}</span>
                   </div>`
                : '';

            const manage = e.canManage
                ? `<a href="/contests/entries/${encodeURIComponent(e.id)}/edit" class="text-link text-sm">EDIT</a>`
                : `<a href="${href}" class="text-link text-sm">VIEW ENTRY</a>`;

            return `
                <article class="card recipe-card contest-card">
                    <a href="${href}" class="contest-card-link">
                        <div class="card-img contest-card-media">
                            ${badge}
                            ${mediaHtml(e, title)}
                        </div>
                        <div class="card-body">
                            <h3>${title}</h3>
                            <p>${escapeHtml(e.excerpt || 'No description provided.')}</p>
                        </div>
                    </a>
                    <div class="card-footer flex-between">
                        <span class="category-label">BY ${author.toUpperCase()}</span>
                        ${manage}
                    </div>
                </article>`;
        }).join('');
    }

    function renderPagination(totalPages) {
        if (!paginationWrapper) return;
        if (totalPages <= 1) { paginationWrapper.innerHTML = ''; return; }

        let html = '<ul class="pagination flex-row">';
        html += `<li><a href="#" class="btn btn-outline btn-sm ${state.page === 1 ? 'disabled' : ''}" data-page="${state.page - 1}">Previous</a></li>`;
        for (let i = 1; i <= totalPages; i++) {
            html += `<li><a href="#" class="btn ${i === state.page ? 'btn-primary' : 'btn-outline'} btn-sm" data-page="${i}">${i}</a></li>`;
        }
        html += `<li><a href="#" class="btn btn-outline btn-sm ${state.page === totalPages ? 'disabled' : ''}" data-page="${state.page + 1}">Next</a></li>`;
        html += '</ul>';
        paginationWrapper.innerHTML = html;

        paginationWrapper.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                const target = parseInt(link.getAttribute('data-page'), 10);
                if (target && target !== state.page && target >= 1 && target <= totalPages) {
                    state.page = target;
                    fetchEntries();
                    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            });
        });
    }

    let searchTimeout;
    searchInput?.addEventListener('input', (e) => {
        clearTimeout(searchTimeout);
        state.search = e.target.value.trim();
        state.page = 1;
        searchTimeout = setTimeout(fetchEntries, 400);
    });

    fetchEntries();
});
