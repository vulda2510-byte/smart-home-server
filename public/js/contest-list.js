// public/js/contest-list.js
// Trang danh sách cuộc thi (/contests/list).
//
// Cấu trúc bám đúng recipes.js / tips.js: một `state` riêng, gọi /api/v1/contests,
// và mọi dữ liệu do người dùng nhập đều đi qua escapeHtml (dom-utils.js) trước
// khi ghép vào innerHTML.
//
// Việc lọc bản nháp và kiểm tra quyền do SERVER làm; ở đây chỉ hiển thị.

document.addEventListener('DOMContentLoaded', () => {
    const page = document.querySelector('.contests-list-page');
    const gridContainer = document.getElementById('contestsGridContainer');
    if (!page || !gridContainer) return;

    const paginationWrapper = document.getElementById('contestPaginationWrapper');
    const searchInput = document.getElementById('contestSearchInput');
    const categoryButtons = page.querySelectorAll('.contest-category-pill');
    const statusFilter = document.getElementById('contestStatusFilter');
    const typeFilter = document.getElementById('contestTypeFilter');
    const sortFilter = document.getElementById('contestSortFilter');

    const canAuthor = page.dataset.canAuthor === 'true';

    const state = {
        search: '', category: '', status: '', type: '',
        sort: 'newest', page: 1, limit: 8, total: 0
    };

    // Đọc ?search= từ URL nếu có (cùng hành vi với trang Recipes).
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('search')) {
        state.search = urlParams.get('search');
        if (searchInput) searchInput.value = state.search;
    }

    // ---------- Tải dữ liệu ----------

    async function fetchContests() {
        gridContainer.innerHTML =
            '<p class="text-muted text-center w-100" style="grid-column: 1/-1;">Loading prestigious contests...</p>';

        const params = new URLSearchParams({
            page: state.page,
            limit: state.limit,
            search: state.search,
            category: state.category,
            sort: state.sort
        });
        if (state.status) params.set('status', state.status);
        if (state.type) params.set('type', state.type);

        try {
            const response = await fetch(`/api/v1/contests?${params.toString()}`, {
                credentials: 'same-origin'
            });
            const data = await response.json();

            if (!response.ok || !data.success) {
                renderState('⚠️', 'Could not load contests.',
                    escapeHtml(data.message || 'Please check your connection and try again.'));
                return;
            }

            state.total = data.total || 0;

            if (!Array.isArray(data.data) || data.data.length === 0) {
                renderEmpty();
                return;
            }

            renderGrid(data.data);
            renderPagination(Math.ceil(state.total / state.limit));
        } catch (error) {
            console.error('Error fetching contests:', error);
            renderState('⚠️', 'Error connecting to the server.', 'Please try again in a moment.');
        }
    }

    // ---------- Hiển thị ----------

    // Trạng thái rỗng / lỗi: dùng lại .recipes-empty của Recipes (recipe-access.css).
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
        const hasFilters = !!(state.search || state.category || state.status || state.type);
        if (hasFilters) {
            renderState('🔍', 'No contests match your current filters.',
                'Try clearing the search box or choosing a different category.');
        } else {
            renderState('🏆', 'There are no contests to show yet.',
                canAuthor
                    ? 'Be the first to <a href="/contests/new" class="text-link">host a contest</a>.'
                    : '');
        }
    }

    /**
     * Vùng ảnh.
     * Có ảnh -> <img> kèm data-fallback-* (dom-utils.js tự thay bằng ô giữ chỗ
     * nếu tệp hỏng). Không ảnh -> render thẳng ô giữ chỗ. Hai trường hợp trông
     * giống hệt nhau nên không bao giờ thấy biểu tượng "ảnh vỡ".
     */
    function mediaHtml(contest, title) {
        if (!contest.thumbnail_url) {
            return '<span class="media-fallback" aria-hidden="true">🏆</span>';
        }
        return `<img src="${escapeHtml(contest.thumbnail_url)}" alt="${title}" loading="lazy"
                     data-fallback-icon="🏆" data-fallback-class="media-fallback">`;
    }

    function formatRange(contest) {
        const start = formatShortDate(contest.start_date);
        const end = formatShortDate(contest.end_date);
        if (start && end) return `${start} → ${end}`;
        if (start) return `From ${start}`;
        if (end) return `Until ${end}`;
        return 'Dates to be announced';
    }

    function renderGrid(contests) {
        gridContainer.innerHTML = contests.map(c => {
            const title = escapeHtml(c.title);
            const host = escapeHtml(c.author ? c.author.username : 'James Thew');
            const category = (c.categories && c.categories.length > 0)
                ? escapeHtml(c.categories[0].name).toUpperCase()
                : 'GENERAL';

            // Huy hiệu do SERVER tính (status, publish_status, isClosingSoon).
            const badges = [
                c.isDraft ? '<span class="contest-badge contest-badge-draft">Draft</span>' : '',
                c.status ? `<span class="contest-badge contest-badge-${escapeHtml(c.status)}">${escapeHtml(c.status)}</span>` : '',
                c.isClosingSoon && !c.isDraft
                    ? '<span class="contest-badge contest-badge-closing">Closing soon</span>' : '',
                c.is_featured ? '<span class="contest-badge contest-badge-featured">Featured</span>' : ''
            ].join('');

            const href = `/contests/detail/${encodeURIComponent(c.id)}`;

            /**
             * Quick Actions của CHỦ CUỘC THI (Sprint 3).
             *
             * `canManage` do SERVER tính (chủ cuộc thi hoặc admin) - người khác
             * không nhận được cờ này nên không bao giờ thấy các nút dưới đây.
             * Server vẫn kiểm tra lại quyền ở mọi đường ghi; đây chỉ là lối tắt
             * để chủ cuộc thi không phải quay về Profile.
             *
             * "Statistics" chỉ dành cho CHỦ cuộc thi: trang /profile/contests/:id/
             * statistics là khu vực của người tổ chức, admin quản lý ở /admin.
             */
            const manage = c.canManage
                ? `<span class="contest-card-manage">
                       <a href="/contests/${encodeURIComponent(c.id)}/edit" class="text-link text-sm">EDIT</a>
                       <a href="/contests/detail/${encodeURIComponent(c.id)}#contest-entries" class="text-link text-sm">ENTRIES</a>
                       ${c.isOwner
                           ? `<a href="/profile/contests/${encodeURIComponent(c.id)}/statistics" class="text-link text-sm">STATS</a>`
                           : ''}
                       <button type="button" class="btn-link-danger btn-delete-contest"
                               data-contest-id="${escapeHtml(c.id)}">DELETE</button>
                   </span>`
                : '';

            return `
                <article class="card recipe-card contest-card">
                    <a href="${href}" class="contest-card-link">
                        <div class="card-img contest-card-media">
                            ${badges ? `<div class="contest-card-flags">${badges}</div>` : ''}
                            ${mediaHtml(c, title)}
                        </div>
                        <div class="card-body">
                            <span class="contest-card-eyebrow">${category}</span>
                            <h3>${title}</h3>
                            <p>${escapeHtml(c.description || 'Details coming soon.')}</p>
                            <div class="contest-card-meta">
                                <span class="meta-text">📅 ${escapeHtml(formatRange(c))}</span>
                                ${c.location ? `<span class="meta-text">📍 ${escapeHtml(c.location)}</span>` : ''}
                                <span class="meta-text">🏷️ ${escapeHtml(c.type || 'online')} · ${escapeHtml(c.scale || 'small')}</span>
                            </div>
                        </div>
                    </a>
                    <div class="card-footer flex-between">
                        <span class="category-label">BY ${host.toUpperCase()}</span>
                        ${manage || `<a href="${href}" class="text-link text-sm">VIEW CONTEST</a>`}
                    </div>
                </article>`;
        }).join('');
    }

    // Phân trang: cùng markup .pagination với trang Recipes.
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
                    fetchContests();
                    window.scrollTo({ top: 200, behavior: 'smooth' });
                }
            });
        });
    }

    // ---------- Xoá (chủ cuộc thi / admin) ----------
    gridContainer.addEventListener('click', async (e) => {
        const btn = e.target.closest('.btn-delete-contest');
        if (!btn) return;
        e.preventDefault();

        if (btn.disabled) return;
        btn.disabled = true;
        const confirmed = await window.LifecycleUI.confirmAction({
            title: 'Delete this contest?',
            lead: 'This contest will be moved to Trash and removed from public view.',
            detail: 'Entries already submitted are kept. It is not permanently deleted immediately - an administrator can still restore it afterwards.',
            confirmLabel: 'Delete contest',
            danger: true
        });
        if (!confirmed) { btn.disabled = false; return; }

        try {
            const response = await fetch(`/api/v1/contests/${btn.dataset.contestId}`, {
                method: 'DELETE',
                credentials: 'same-origin'
            });
            if (response.status === 204) { fetchContests(); return; }
            const result = await response.json().catch(() => ({}));
            alert(result.message || 'Could not delete the contest.');
        } catch (error) {
            console.error('Error deleting contest:', error);
            alert('Connection error. Please try again.');
        }
        btn.disabled = false;
    });

    // ---------- Sự kiện lọc ----------

    let searchTimeout;
    searchInput?.addEventListener('input', (e) => {
        clearTimeout(searchTimeout);
        state.search = e.target.value.trim();
        state.page = 1;
        searchTimeout = setTimeout(fetchContests, 400);
    });

    categoryButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            categoryButtons.forEach(b => {
                b.classList.remove('btn-primary', 'active');
                b.classList.add('btn-outline');
            });
            btn.classList.remove('btn-outline');
            btn.classList.add('btn-primary', 'active');

            state.category = btn.getAttribute('data-category');
            state.page = 1;
            fetchContests();
        });
    });

    const bind = (el, key) => el?.addEventListener('change', (e) => {
        state[key] = e.target.value;
        state.page = 1;
        fetchContests();
    });
    bind(statusFilter, 'status');
    bind(typeFilter, 'type');
    bind(sortFilter, 'sort');

    fetchContests();
});
