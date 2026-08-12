// public/js/recipes.js

document.addEventListener('DOMContentLoaded', () => {
    // 1. Quản lý trạng thái bộ lọc toàn cục của trang
    const state = {
        search: '',
        category: '', // rỗng = tất cả; các giá trị khác là slug lấy từ bảng categories
        difficulty: '',
        sort: 'newest',
        page: 1,
        limit: 6 // Mỗi trang hiển thị 6 bài viết
    };

    // Quyền của người xem do server gắn vào thẻ <main>. Chỉ dùng để hiển thị
    // (badge / ổ khoá) - việc lọc dữ liệu đã được server làm trước khi trả về.
    const pageEl = document.querySelector('.recipes-page');
    const canViewPremium = pageEl?.dataset.canViewPremium === 'true';
    const planName = pageEl?.dataset.planName || 'Guest';

    // Khai báo các Element tương tác
    const searchInput = document.getElementById('recipeSearchInput');
    const categoryButtons = document.querySelectorAll('.category-pill');
    const difficultyFilter = document.getElementById('difficultyFilter');
    const sortFilter = document.getElementById('sortFilter');
    const gridContainer = document.getElementById('recipesGridContainer');
    const paginationWrapper = document.getElementById('paginationWrapper');

    // Đọc tham số ?search= từ URL nếu có
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('search')) {
        state.search = urlParams.get('search');
        if (searchInput) searchInput.value = state.search;
    }

    // 2. Hàm Fetch dữ liệu từ API dựa trên trạng thái Filter + Pagination
    async function fetchFilteredRecipes() {
        if (!gridContainer) return;
        gridContainer.innerHTML = '<p class="text-muted text-center" style="grid-column: 1/-1;">Gathering culinary formulas...</p>';
        
        // data-category đã là slug thật trong bảng categories nên gửi thẳng lên.
        const queryParams = new URLSearchParams({
            page: state.page,
            limit: state.limit,
            search: state.search,
            category: state.category,
            difficulty: state.difficulty,
            sort: state.sort
        });

        try {
            const response = await fetch(`/api/v1/recipes?${queryParams.toString()}`);
            const data = await response.json();

            if (response.ok && data.success && Array.isArray(data.data) && data.data.length > 0) {
                renderRecipeGrid(data.data);
                
                // Tính toán tổng số trang dựa trên data.total trả về từ Backend Controller
                const totalItems = data.total || data.data.length;
                const totalPages = Math.ceil(totalItems / state.limit);

                renderPagination({
                    totalPages: totalPages,
                    currentPage: state.page
                });
            } else {
                // Trạng thái rỗng: phân biệt "lọc không ra" với "bị ẩn vì thiếu quyền".
                const hasFilters = !!(state.search || state.category || state.difficulty);
                const upgradeHint = canViewPremium
                    ? ''
                    : `<p class="text-muted text-sm mt-10">
                           You are browsing as <strong>${planName}</strong>, so member-only recipes are hidden.
                           <a href="/membership" class="text-link">See membership plans</a> to unlock them.
                       </p>`;

                gridContainer.innerHTML = `
                    <div class="recipes-empty">
                        <span class="recipes-empty-icon">${hasFilters ? '🔍' : '🍽️'}</span>
                        <p class="text-muted text-lg">
                            ${hasFilters
                                ? 'No recipes match your current filters.'
                                : 'There are no recipes to show yet.'}
                        </p>
                        ${hasFilters ? '<p class="text-muted text-sm mt-10">Try clearing the search box or choosing a different category.</p>' : ''}
                        ${upgradeHint}
                    </div>
                `;
                if (paginationWrapper) paginationWrapper.innerHTML = '';
            }
        } catch (error) {
            console.error('Error fetching recipes:', error);
            gridContainer.innerHTML = '<p class="text-danger text-center" style="grid-column: 1/-1;">Error connecting to server database.</p>';
        }
    }

    // 3. Render lưới thẻ Recipe Card
    function renderRecipeGrid(recipes) {
        let html = '';
        recipes.forEach(recipe => {
            // Mọi dữ liệu do người dùng nhập (tiêu đề, mô tả, danh mục...) phải
            // đi qua escapeHtml trước khi ghép vào innerHTML - xem dom-utils.js.
            const title = escapeHtml(recipe.title);
            const difficulty = escapeHtml(recipe.difficulty || 'Medium');
            
            // Xử lý thời gian nấu chuẩn từ DB
            const cookTime = recipe.cook_time_minutes || recipe.prep_time_minutes;
            const duration = cookTime ? `${cookTime} mins` : (recipe.cooking_time || '30 mins');

            // Xử lý danh mục từ DB (sử dụng as: 'categories' từ Repository)
            const categoryName = recipe.category_name 
                || (recipe.categories && recipe.categories.length > 0 ? recipe.categories[0].name : null)
                || 'GENERAL';
            
            // Lấy đường dẫn ảnh
            const imageUrl = recipe.thumbnail_url || recipe.thumbnailUrl || recipe.image;

            // Xử lý HTML hiển thị ảnh chuẩn chuỗi Template Literal
            const imageHtml = imageUrl
                ? `<img src="${escapeHtml(imageUrl)}" alt="${title}" onerror="this.onerror=null; this.parentElement.textContent='📸';">`
                : `<span>📸 ${title}</span>`;

            // Huy hiệu cấp gói (FREE / PREMIUM / VIP) và ổ khoá.
            // tierKey + locked đều do SERVER tính - client chỉ hiển thị.
            const tierKey = recipe.tierKey || 'free';
            const tierName = escapeHtml(recipe.tierName || 'Free');
            const tierClass = tierKey === 'free' ? 'tier-badge-free'
                : (tierKey === 'premium' ? 'tier-badge-premium' : 'tier-badge-vip');
            const tierBadge = `<span class="tier-badge ${tierClass}">${tierName}</span>`;

            const lockIcon = recipe.locked ? '<span class="recipe-lock-icon">🔒</span>' : '';
            const lockNote = recipe.locked
                ? `<span class="recipe-lock-note">🔒 Requires the ${tierName} plan</span>`
                : '';
            const footerLink = recipe.locked
                ? `<a href="/membership" class="text-link text-sm">UNLOCK WITH ${tierName.toUpperCase()}</a>`
                : `<a href="/recipes/detail/${recipe.id}" class="text-link text-sm">VIEW RECIPE</a>`;

            html += `
                <div class="card recipe-card${recipe.locked ? ' recipe-card-locked' : ''}">
                    <a href="/recipes/detail/${recipe.id}" style="text-decoration: none; color: inherit; display: flex; flex-direction: column; flex-grow: 1;">
                        <div class="card-img">
                            ${imageHtml}
                            ${lockIcon}
                        </div>
                        <div class="card-body">
                            <h3>${title}</h3>
                            <p>${recipe.description ? escapeHtml(recipe.description.substring(0, 90)) + '...' : 'Curated culinary guide.'}</p>
                            <div class="recipe-meta flex-row">
                                <span class="badge">${difficulty}</span>
                                <span class="meta-text">⏱️ ${duration}</span>
                                ${tierBadge}
                            </div>
                            ${lockNote}
                        </div>
                    </a>
                    <div class="card-footer flex-between">
                        <span class="category-label">${escapeHtml(categoryName).toUpperCase()}</span>
                        ${footerLink}
                    </div>
                </div>
            `;
        });
        gridContainer.innerHTML = html;
    }

    // 4. Khởi dựng hệ thống Phân trang
    function renderPagination(pagination) {
        if (!paginationWrapper) return;

        const { totalPages, currentPage } = pagination;
        if (totalPages <= 1) {
            paginationWrapper.innerHTML = '';
            return;
        }

        let html = '<ul class="pagination flex-row">';
        
        // Nút Previous
        html += `<li><a href="#" class="btn btn-outline btn-sm ${currentPage === 1 ? 'disabled' : ''}" data-page="${currentPage - 1}">Previous</a></li>`;

        // Các nút số trang
        for (let i = 1; i <= totalPages; i++) {
            html += `<li><a href="#" class="btn ${i === currentPage ? 'btn-primary' : 'btn-outline'} btn-sm" data-page="${i}">${i}</a></li>`;
        }

        // Nút Next
        html += `<li><a href="#" class="btn btn-outline btn-sm ${currentPage === totalPages ? 'disabled' : ''}" data-page="${currentPage + 1}">Next</a></li>`;
        
        html += '</ul>';
        paginationWrapper.innerHTML = html;

        // Bắt sự kiện chuyển trang
        paginationWrapper.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                const targetPage = parseInt(link.getAttribute('data-page'));
                if (targetPage && targetPage !== state.page && targetPage >= 1 && targetPage <= totalPages) {
                    state.page = targetPage;
                    fetchFilteredRecipes();
                    window.scrollTo({ top: 200, behavior: 'smooth' });
                }
            });
        });
    }

    // 5. Sự kiện Tìm kiếm & Bộ lọc
    let searchTimeout;
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            clearTimeout(searchTimeout);
            state.search = e.target.value.trim();
            state.page = 1;
            searchTimeout = setTimeout(fetchFilteredRecipes, 400);
        });
    }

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
            fetchFilteredRecipes();
        });
    });

    if (difficultyFilter) {
        difficultyFilter.addEventListener('change', (e) => {
            state.difficulty = e.target.value;
            state.page = 1;
            fetchFilteredRecipes();
        });
    }

    if (sortFilter) {
        sortFilter.addEventListener('change', (e) => {
            state.sort = e.target.value;
            state.page = 1;
            fetchFilteredRecipes();
        });
    }

    // Chạy tải dữ liệu lần đầu
    fetchFilteredRecipes();
});