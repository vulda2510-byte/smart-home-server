// public/js/tips.js
// Section "✨ Cooking Tips" nhúng trong trang /recipes.
//
// ĐỘC LẬP HOÀN TOÀN VỚI RECIPES:
//   - toàn bộ trạng thái nằm trong `state` của IIFE này, không có biến toàn cục,
//   - chỉ đọc/ghi các element có tiền tố "tip",
//   - gọi riêng /api/v1/tips.
// Vì vậy đổi tìm kiếm / bộ lọc / Load More của Tips không ảnh hưởng gì tới lưới
// Recipes phía trên, và ngược lại.
//
// Mọi dữ liệu do người dùng nhập đều đi qua escapeHtml (dom-utils.js) trước khi
// ghép vào innerHTML.

document.addEventListener('DOMContentLoaded', () => {
    const section = document.getElementById('cooking-tips');
    if (!section) return;

    const gridContainer = document.getElementById('tipsGridContainer');
    const loadMoreWrapper = document.getElementById('tipsLoadMoreWrapper');
    const searchInput = document.getElementById('tipSearchInput');
    const categoryButtons = section.querySelectorAll('.tip-category-pill');
    const featuredFilter = document.getElementById('tipFeaturedFilter');
    const sortFilter = document.getElementById('tipSortFilter');

    // Người xem có được đăng tip không - server tính, client chỉ hiển thị.
    const canAuthor = section.dataset.canAuthor === 'true';

    const state = {
        search: '',
        category: '',
        featured: '',
        sort: 'newest',
        page: 1,
        limit: 6,
        // Load More cộng dồn kết quả, nên phải giữ lại những gì đã tải.
        loaded: [],
        total: 0,
        isLoading: false
    };

    // ---------- Tải dữ liệu ----------

    async function fetchTips({ append = false } = {}) {
        if (!gridContainer || state.isLoading) return;
        state.isLoading = true;

        if (!append) {
            state.page = 1;
            state.loaded = [];
            gridContainer.innerHTML =
                '<p class="text-muted text-center w-100" style="grid-column: 1/-1;">Gathering kitchen wisdom...</p>';
        }

        const queryParams = new URLSearchParams({
            page: state.page,
            limit: state.limit,
            search: state.search,
            category: state.category,
            sort: state.sort
        });
        if (state.featured) queryParams.set('featured', state.featured);

        try {
            const response = await fetch(`/api/v1/tips?${queryParams.toString()}`, {
                credentials: 'same-origin'
            });
            const data = await response.json();

            if (!response.ok || !data.success) {
                renderError(data.message);
                return;
            }

            state.total = data.total || 0;
            state.loaded = append ? state.loaded.concat(data.data) : data.data;

            if (state.loaded.length === 0) {
                renderEmpty();
            } else {
                renderGrid(state.loaded);
            }
            renderLoadMore();
        } catch (error) {
            console.error('Error fetching tips:', error);
            renderError();
        } finally {
            state.isLoading = false;
        }
    }

    // ---------- Hiển thị ----------

    // Trạng thái rỗng / lỗi: DÙNG LẠI đúng .recipes-empty của module Recipes
    // (recipe-access.css) nên hai section rỗng trông giống hệt nhau.
    function stateBlock(icon, message, hint) {
        return `
            <div class="recipes-empty">
                <span class="recipes-empty-icon">${icon}</span>
                <p class="text-muted text-lg">${escapeHtml(message)}</p>
                ${hint ? `<p class="text-muted text-sm mt-10">${hint}</p>` : ''}
            </div>`;
    }

    function renderError(message) {
        gridContainer.innerHTML = stateBlock('⚠️', 'Could not load cooking tips.',
            escapeHtml(message || 'Please check your connection and try again.'));
        if (loadMoreWrapper) loadMoreWrapper.innerHTML = '';
    }

    function renderEmpty() {
        const hasFilters = !!(state.search || state.category || state.featured);

        if (hasFilters) {
            gridContainer.innerHTML = stateBlock('🔍', 'No cooking tips match your current filters.',
                'Try clearing the search box or choosing a different category.');
        } else {
            gridContainer.innerHTML = stateBlock('💡', 'There are no cooking tips to show yet.',
                canAuthor
                    ? 'Know a trick worth passing on? <a href="/tips/new" class="text-link">Share the first tip</a>.'
                    : '');
        }
        if (loadMoreWrapper) loadMoreWrapper.innerHTML = '';
    }

    /**
     * Vùng ảnh của thẻ.
     * - Có ảnh  -> <img> kèm data-fallback-* : nếu tệp hỏng/mất, dom-utils.js
     *              tự thay bằng đúng ô giữ chỗ bên dưới.
     * - Không ảnh -> render thẳng ô giữ chỗ.
     * Hai trường hợp trông giống hệt nhau, nên không bao giờ thấy "ảnh vỡ".
     */
    function mediaHtml(tip, title) {
        if (!tip.thumbnail_url) {
            return '<span class="media-fallback" aria-hidden="true">💡</span>';
        }
        return `<img src="${escapeHtml(tip.thumbnail_url)}" alt="${title}" loading="lazy"
                     data-fallback-icon="💡" data-fallback-class="media-fallback">`;
    }

    function renderGrid(tips) {
        gridContainer.innerHTML = tips.map(tip => {
            const title = escapeHtml(tip.title);
            const author = escapeHtml(tip.author ? tip.author.username : 'James Thew');
            const category = (tip.categories && tip.categories.length > 0)
                ? escapeHtml(tip.categories[0].name).toUpperCase()
                : 'GENERAL';

            // Huy hiệu do SERVER tính (is_featured từ DB, isLatest từ created_at).
            const badges = [
                tip.is_featured ? '<span class="tip-badge tip-badge-featured">Featured</span>' : '',
                tip.isLatest ? '<span class="tip-badge tip-badge-latest">New</span>' : '',
                tip.status && tip.status !== 'published'
                    ? `<span class="tip-badge tip-badge-draft">${escapeHtml(tip.status)}</span>`
                    : ''
            ].join('');

            const href = `/tips/detail/${encodeURIComponent(tip.id)}`;

            // Thứ tự đọc: danh mục -> tiêu đề -> tóm tắt -> tác giả/ngày.
            return `
                <article class="tip-card">
                    <a class="tip-card-link" href="${href}">
                        <div class="tip-card-media">
                            ${badges ? `<div class="tip-card-flags">${badges}</div>` : ''}
                            ${mediaHtml(tip, title)}
                        </div>
                        <div class="tip-card-body">
                            <span class="tip-card-eyebrow">${category}</span>
                            <h3 class="tip-card-title">${title}</h3>
                            <p class="tip-card-excerpt">${escapeHtml(tip.excerpt || '')}</p>
                        </div>
                    </a>
                    <div class="tip-card-footer">
                        <span class="tip-card-author">by ${author}</span>
                        <span class="tip-card-date">${formatShortDate(tip.created_at)}</span>
                    </div>
                </article>`;
        }).join('');
    }

    // Nút Load More: chỉ hiện khi còn dữ liệu chưa tải.
    function renderLoadMore() {
        if (!loadMoreWrapper) return;

        if (state.loaded.length >= state.total) {
            loadMoreWrapper.innerHTML = state.total > state.limit
                ? `<span class="text-muted text-sm">All ${state.total} tips shown</span>`
                : '';
            return;
        }

        loadMoreWrapper.innerHTML = `
            <button type="button" id="tipsLoadMoreBtn" class="btn btn-outline btn-sm">
                Load more tips (${state.loaded.length} of ${state.total})
            </button>`;

        document.getElementById('tipsLoadMoreBtn')?.addEventListener('click', () => {
            state.page += 1;
            fetchTips({ append: true });
        });
    }

    // ---------- Sự kiện lọc (chỉ tác động tới state của Tips) ----------

    let searchTimeout;
    searchInput?.addEventListener('input', (e) => {
        clearTimeout(searchTimeout);
        state.search = e.target.value.trim();
        searchTimeout = setTimeout(() => fetchTips(), 400);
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
            fetchTips();
        });
    });

    featuredFilter?.addEventListener('change', (e) => {
        state.featured = e.target.value;
        fetchTips();
    });

    sortFilter?.addEventListener('change', (e) => {
        state.sort = e.target.value;
        fetchTips();
    });

    // Tải lần đầu.
    fetchTips();
});
