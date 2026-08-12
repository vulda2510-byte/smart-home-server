// public/js/profile-feedback.js
// Profile > Feedback - góp ý của CHÍNH người dùng.
//
// API chỉ trả về dòng của người đang đăng nhập (service ép phạm vi theo
// userId), nên script này không có khái niệm "của ai" và không thể xin xem
// góp ý của người khác.

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    const list = document.getElementById('myFbList');
    if (!list) return;

    const shown = document.getElementById('myFbShown');
    const pagination = document.getElementById('myFbPagination');
    const searchInput = document.getElementById('myFbSearch');
    const statusFilter = document.getElementById('myFbStatus');
    const categoryFilter = document.getElementById('myFbCategory');
    const ratingFilter = document.getElementById('myFbRating');
    const resetBtn = document.getElementById('myFbReset');

    const LIMIT = 10;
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

    function starsHtml(rating) {
        const n = Number(rating) || 0;
        return `<span class="fb-stars" title="${n} of 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
    }

    // ---------------------------------------------------------------
    // Một thẻ góp ý
    // ---------------------------------------------------------------
    function cardHtml(item) {
        const meta = [];
        meta.push(`Ticket: <strong>${esc(item.ticketNumber)}</strong>`);
        meta.push(`Category: ${esc(item.categoryLabel)}`);
        meta.push(`Submitted ${esc(shortDate(item.createdAt))}`);
        meta.push(`Reply: ${esc(item.replyStatus)}`);

        // Nút Withdraw chỉ xuất hiện khi SERVER nói còn được rút. Client không
        // tự tính lại mốc 24 giờ - nếu tính hai nơi thì hai nơi sẽ lệch.
        const actions = item.canWithdraw
            ? `<div class="fb-actions">
                   <button type="button" class="btn-danger-outline" data-act="withdraw" data-id="${esc(item.id)}">
                       Withdraw
                   </button>
                   <span class="field-hint">Available until ${esc(shortDate(item.withdrawDeadline))}</span>
               </div>`
            : '';

        const withdrawnBadge = item.isWithdrawn
            ? '<span class="fb-status fb-status-withdrawn">Withdrawn</span>'
            : `<span class="fb-status fb-status-${esc(item.status)}">${esc(item.statusLabel)}</span>`;

        // Câu trả lời MỚI NHẤT hiện ngay trên thẻ; toàn bộ lịch sử nằm sau nút
        // "View history" bên dưới - xem chú thích ở phần lịch sử.
        const reply = item.hasReply
            ? `<div class="fb-reply">
                   <p class="fb-reply-label">Latest reply${item.repliedAt ? ` &middot; ${esc(shortDate(item.repliedAt))}` : ''}</p>
                   <p class="fb-reply-text">${esc(item.reply)}</p>
               </div>`
            : '';

        return `
            <article class="fb-card${item.isWithdrawn ? ' is-withdrawn' : ''}" data-id="${esc(item.id)}">
                <div class="fb-card-head">
                    ${starsHtml(item.rating)}
                    ${withdrawnBadge}
                </div>
                <p class="fb-card-text">${esc(item.message)}</p>
                <div class="fb-meta">${meta.map(m => `<span>${m}</span>`).join('')}</div>
                ${reply}
                ${actions}

                <!-- Lịch sử nạp theo YÊU CẦU, không nạp sẵn cho cả trang: một
                     trang 10 phiếu sẽ thành 10 truy vấn lịch sử mà đa số người
                     dùng không mở tới. -->
                <div class="st-toggle">
                    <button type="button" class="btn-gold-outline" data-act="history" data-id="${esc(item.id)}">
                        View history
                    </button>
                </div>
                <div class="st-panel" data-history-for="${esc(item.id)}" hidden></div>
            </article>`;
    }

    // ---------------------------------------------------------------
    // Nạp dữ liệu
    // ---------------------------------------------------------------
    function buildQuery() {
        const params = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
        if (searchInput.value.trim()) params.set('search', searchInput.value.trim());
        if (statusFilter.value) params.set('status', statusFilter.value);
        if (categoryFilter.value) params.set('category', categoryFilter.value);
        if (ratingFilter.value) params.set('rating', ratingFilter.value);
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
        list.innerHTML = emptyState('fa-hourglass', 'Loading your feedback…');
        try {
            const res = await fetch(`/api/v1/feedback/mine?${buildQuery()}`);
            const data = await res.json();

            if (!res.ok || !data.success) {
                list.innerHTML = emptyState('fa-circle-xmark', 'Could not load your feedback', data.message || '');
                pagination.innerHTML = '';
                return;
            }

            shown.textContent = `${data.rows.length} of ${data.count}`;
            list.innerHTML = data.rows.length
                ? data.rows.map(cardHtml).join('')
                : emptyState('fa-comment-dots', 'You have not sent any feedback yet',
                    'Use the Send new feedback button to tell us what you think.');
            renderPagination(data.count);
        } catch (_) {
            list.innerHTML = emptyState('fa-circle-xmark', 'Could not load your feedback');
            pagination.innerHTML = '';
        }
    }

    // ---------------------------------------------------------------
    // Lịch sử phiếu (Sprint 7, Phần 4)
    // ---------------------------------------------------------------
    // Timeline / Reply History / Notification History do
    // public/js/support-timeline.js vẽ - cùng một hàm với trang Profile >
    // Contact Requests và khung tra cứu của admin.
    list.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-act="history"]');
        if (!button) return;

        const id = button.dataset.id;
        const panel = list.querySelector(`[data-history-for="${CSS.escape(id)}"]`);
        if (!panel) return;

        if (!panel.hidden) {
            panel.hidden = true;
            button.textContent = 'View history';
            return;
        }

        panel.hidden = false;
        button.textContent = 'Hide history';
        await window.loadSupportTimeline('feedback', id, panel);
    });

    // ---------------------------------------------------------------
    // Rút lại
    // ---------------------------------------------------------------
    list.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-act="withdraw"]');
        if (!button) return;

        if (!window.confirm('Withdraw this feedback? This cannot be undone.')) return;

        button.disabled = true;
        try {
            const res = await fetch(`/api/v1/feedback/${encodeURIComponent(button.dataset.id)}/withdraw`, {
                method: 'PATCH'
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                window.alert(data.message || 'This feedback could not be withdrawn.');
                button.disabled = false;
                return;
            }
            loadList();
        } catch (_) {
            window.alert('This feedback could not be withdrawn.');
            button.disabled = false;
        }
    });

    // ---------------------------------------------------------------
    // Bộ lọc
    // ---------------------------------------------------------------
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

    [statusFilter, categoryFilter, ratingFilter]
        .forEach(el => el.addEventListener('change', () => { page = 1; loadList(); }));

    resetBtn.addEventListener('click', () => {
        searchInput.value = '';
        statusFilter.value = '';
        categoryFilter.value = '';
        ratingFilter.value = '';
        page = 1;
        loadList();
    });

    loadList();
})();
