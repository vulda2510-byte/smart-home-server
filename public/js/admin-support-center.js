// public/js/admin-support-center.js
// Admin > Support Center (Sprint 7, Phần 4).
//
// Chỉ vẽ và gọi API. Mọi con số - kể cả thời gian phản hồi đã định dạng - đều do
// server tính; script này KHÔNG tự cộng hay tự làm tròn lại thứ gì, nếu không
// trang tổng sẽ trôi khỏi hai trang hộp thư mà nó tổng hợp.

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    const root = document.getElementById('scTotal');
    if (!root) return;

    const from = document.getElementById('scFrom');
    const to = document.getElementById('scTo');
    const resetBtn = document.getElementById('scReset');

    const lookupInput = document.getElementById('scLookupInput');
    const lookupBtn = document.getElementById('scLookupBtn');
    const lookupResult = document.getElementById('scLookupResult');

    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = (value === null || value === undefined) ? '—' : value;
    };

    // ---------------------------------------------------------------
    // Số liệu
    // ---------------------------------------------------------------
    function distributionHtml(items) {
        if (!items || !items.length) return '<li>—</li>';
        return items.map(i =>
            `<li><span>${esc(i.label)}</span><strong>${Number(i.total)}</strong></li>`).join('');
    }

    function filterParams() {
        const params = new URLSearchParams();
        if (from.value) params.set('dateFrom', from.value);
        if (to.value) params.set('dateTo', to.value);
        return params;
    }

    async function loadSummary() {
        try {
            const res = await fetch(`/api/v1/support-center/summary?${filterParams().toString()}`);
            const data = await res.json();
            if (!res.ok || !data.success) return;

            const { feedback: f, contact: c, supportCenter: s } = data.data;

            // --- Tổng ---
            set('scTotal', s.totalTickets);
            set('scOpen', s.openTickets);
            set('scClosed', s.closedTickets);
            set('scSpam', s.spamTickets);
            // Thời gian đã được server định dạng ('1d 4h'). Chuỗi rỗng nghĩa là
            // chưa có phiếu nào đủ dữ liệu để đo - hiện '—' thay vì '0s', vì 0
            // giây sẽ bị đọc nhầm thành "trả lời tức thì".
            set('scFirstResponse', s.averageFirstResponse || '—');
            set('scResolution', s.averageResolution || '—');

            // Nói rõ số trung bình dựa trên bao nhiêu phiếu: một con số rút ra từ
            // 2 phiếu không đáng tin như từ 200.
            const note = (id, n) => {
                const el = document.getElementById(id);
                if (el) el.textContent = n ? `based on ${n} ticket${n > 1 ? 's' : ''}` : 'no data yet';
            };
            note('scFirstResponseNote', s.firstResponseMeasured);
            note('scResolutionNote', s.resolutionMeasured);

            // --- Feedback ---
            set('scFbTotal', f.total);
            set('scFbNew', f.new);
            set('scFbProgress', f.inProgress);
            set('scFbResolved', f.resolved);
            set('scFbArchived', f.archived);
            set('scFbSpam', f.spam);
            set('scFbRating', f.total ? Number(f.averageRating).toFixed(1) : '—');
            set('scFbWeekly', f.weekly);
            set('scFbMonthly', f.monthly);

            // --- Contact ---
            set('scCtTotal', c.total);
            set('scCtNew', c.new);
            set('scCtProgress', c.inProgress);
            set('scCtAwaiting', c.awaitingReply);
            set('scCtResolved', c.resolved);
            set('scCtArchived', c.archived);
            set('scCtWeekly', c.weekly);
            set('scCtMonthly', c.monthly);

            document.getElementById('scFbStatusDist').innerHTML = distributionHtml(f.statusDistribution);
            document.getElementById('scFbCategoryDist').innerHTML = distributionHtml(f.categoryDistribution);
            document.getElementById('scCtStatusDist').innerHTML = distributionHtml(c.statusDistribution);
            document.getElementById('scCtCategoryDist').innerHTML = distributionHtml(c.categoryDistribution);
        } catch (_) { /* thẻ giữ nguyên dấu — */ }
    }

    [from, to].forEach(el => el.addEventListener('change', loadSummary));
    resetBtn.addEventListener('click', () => {
        from.value = '';
        to.value = '';
        loadSummary();
    });

    // ---------------------------------------------------------------
    // Tra cứu mã phiếu
    // ---------------------------------------------------------------
    // Timeline dùng chung một hàm vẽ với trang Profile (public/js/support-timeline.js).
    const timelineHtml = window.renderSupportTimeline || (() => '');

    function lookupHtml(result) {
        const t = result.ticket;
        const isFeedback = result.module === 'feedback';

        const fact = (label, value) =>
            `<dt>${esc(label)}</dt><dd>${value === null || value === undefined || value === '' ? '—' : esc(value)}</dd>`;

        const inbox = isFeedback ? '/admin/feedback' : '/admin/contact';

        return `
            <div class="fb-detail-head">
                <span class="sc-module-badge">${isFeedback ? 'Feedback' : 'Contact'}</span>
                <span class="fb-status fb-status-${esc(t.status)}">${esc(t.statusLabel)}</span>
                <code>${esc(t.ticketNumber)}</code>
            </div>

            ${t.subject ? `<h4 class="ct-detail-subject">${esc(t.subject)}</h4>` : ''}
            <p class="fb-detail-message">${esc(t.message)}</p>

            <dl class="about-facts">
                ${fact('Sender', t.sender ? t.sender.name : null)}
                ${fact('Type', t.isGuest ? 'Guest' : 'Member')}
                ${fact('Email', t.sender ? t.sender.email : null)}
                ${isFeedback ? fact('Rating', t.rating ? `${t.rating} of 5` : null) : ''}
                ${fact(isFeedback ? 'Category' : 'Topic', t.categoryLabel)}
                ${fact('Submitted', shortDate(t.createdAt))}
                ${fact('Replies', result.replies.length)}
            </dl>

            ${timelineHtml(result)}

            <div class="form-actions">
                <a href="${inbox}" class="btn-gold-solid">Open in ${isFeedback ? 'Feedback' : 'Contact'} inbox</a>
            </div>`;
    }

    async function doLookup() {
        const ticket = lookupInput.value.trim();
        if (!ticket) {
            lookupResult.innerHTML = '<p class="form-feedback is-error">Enter a ticket number.</p>';
            return;
        }

        lookupBtn.disabled = true;
        lookupResult.innerHTML = '<p class="text-muted">Looking up…</p>';
        try {
            const res = await fetch(`/api/v1/support-center/lookup?ticket=${encodeURIComponent(ticket)}`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                lookupResult.innerHTML =
                    `<p class="form-feedback is-error">${esc(data.message || 'Ticket not found.')}</p>`;
                return;
            }
            lookupResult.innerHTML = lookupHtml(data.data);
        } catch (_) {
            lookupResult.innerHTML = '<p class="form-feedback is-error">Ticket lookup failed.</p>';
        } finally {
            lookupBtn.disabled = false;
        }
    }

    lookupBtn.addEventListener('click', doLookup);
    lookupInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') { event.preventDefault(); doLookup(); }
    });

    loadSummary();
})();
