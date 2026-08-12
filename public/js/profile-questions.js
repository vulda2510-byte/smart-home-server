// public/js/profile-questions.js
// Profile > My Questions - câu hỏi của CHÍNH người dùng.
//
// API chỉ trả về dòng của người đang đăng nhập (service ép phạm vi theo userId),
// nên script này không có khái niệm "của ai" và không thể xin xem câu hỏi của
// người khác.

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    const list = document.getElementById('myQList');
    if (!list) return;

    const shown = document.getElementById('myQShown');
    const pagination = document.getElementById('myQPagination');
    const searchInput = document.getElementById('myQSearch');
    const statusFilter = document.getElementById('myQStatus');
    const categoryFilter = document.getElementById('myQCategory');
    const resetBtn = document.getElementById('myQReset');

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

    // ---------------------------------------------------------------
    // Một thẻ câu hỏi
    // ---------------------------------------------------------------
    function cardHtml(item) {
        const meta = [];
        meta.push(`Ticket: <strong>${esc(item.ticketNumber)}</strong>`);
        meta.push(`Category: ${esc(item.categoryLabel)}`);
        meta.push(`Asked ${esc(shortDate(item.createdAt))}`);

        /**
         * "Times Asked" chỉ có ý nghĩa khi lớn hơn 1.
         *
         * Hiện "asked 1 time" trên mọi thẻ vừa thừa vừa gây hiểu nhầm rằng con số
         * đó là thứ người dùng cần theo dõi.
         */
        if (item.timesAsked > 1) {
            meta.push(`Asked by <strong>${item.timesAsked}</strong> people`);
        }

        const statusBadge = item.isWithdrawn
            ? '<span class="fb-status fb-status-withdrawn">Withdrawn</span>'
            : `<span class="fb-status faq-status faq-qstatus-${esc(item.status)}">${esc(item.statusLabel)}</span>`;

        // Chỉ dẫn tới mục FAQ khi nó đã THẬT SỰ được xuất bản - service đã lọc,
        // nhưng nhắc lại ở đây để rõ vì sao có thể vắng mặt.
        const converted = item.convertedFaqId
            ? `<div class="fb-reply">
                   <p class="fb-reply-label">Published as a FAQ</p>
                   <p class="fb-reply-text">
                       <a href="/faq/${esc(item.convertedFaqId)}">${esc(item.convertedFaqTitle)}</a>
                   </p>
               </div>`
            : '';

        // Nút Withdraw chỉ xuất hiện khi SERVER nói còn được rút. Client không tự
        // tính lại mốc 24 giờ - nếu tính hai nơi thì hai nơi sẽ lệch.
        const actions = item.canWithdraw
            ? `<div class="fb-actions">
                   <button type="button" class="btn-danger-outline" data-act="withdraw" data-id="${esc(item.id)}">
                       Withdraw
                   </button>
                   <span class="field-hint">Available until ${esc(shortDate(item.withdrawDeadline))}</span>
               </div>`
            : '';

        return `
            <article class="fb-card${item.isWithdrawn ? ' is-withdrawn' : ''}" data-id="${esc(item.id)}">
                <div class="fb-card-head">
                    <h4 class="ct-card-subject">${esc(item.title)}</h4>
                    ${statusBadge}
                </div>
                <p class="fb-card-text">${esc(item.question)}</p>
                <div class="fb-meta">${meta.map(m => `<span>${m}</span>`).join('')}</div>
                ${converted}
                ${actions}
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
        list.innerHTML = emptyState('fa-hourglass', 'Loading your questions…');
        try {
            const res = await fetch(`/api/v1/faq/questions/mine?${buildQuery()}`);
            const data = await res.json();

            if (!res.ok || !data.success) {
                list.innerHTML = emptyState('fa-circle-xmark', 'Could not load your questions', data.message || '');
                pagination.innerHTML = '';
                return;
            }

            shown.textContent = `${data.rows.length} of ${data.count}`;
            list.innerHTML = data.rows.length
                ? data.rows.map(cardHtml).join('')
                : emptyState('fa-circle-question', 'You have not asked anything yet',
                    'Use the Ask a question button to send us your first question.');
            renderPagination(data.count);
        } catch (_) {
            list.innerHTML = emptyState('fa-circle-xmark', 'Could not load your questions');
            pagination.innerHTML = '';
        }
    }

    // ---------------------------------------------------------------
    // Rút lại
    // ---------------------------------------------------------------
    list.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-act="withdraw"]');
        if (!button) return;

        if (!window.confirm('Withdraw this question? This cannot be undone.')) return;

        button.disabled = true;
        try {
            const res = await fetch(`/api/v1/faq/questions/${encodeURIComponent(button.dataset.id)}/withdraw`, {
                method: 'PATCH'
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                window.alert(data.message || 'This question could not be withdrawn.');
                button.disabled = false;
                return;
            }
            loadList();
        } catch (_) {
            window.alert('This question could not be withdrawn.');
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

    [statusFilter, categoryFilter]
        .forEach(el => el.addEventListener('change', () => { page = 1; loadList(); }));

    resetBtn.addEventListener('click', () => {
        searchInput.value = '';
        statusFilter.value = '';
        categoryFilter.value = '';
        page = 1;
        loadList();
    });

    loadList();
})();
