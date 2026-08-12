// public/js/support-timeline.js
// Bộ vẽ LỊCH SỬ dùng chung của Support Center (Sprint 7, Phần 4).
//
// Cùng một hàm phục vụ Profile > Feedback, Profile > Contact Requests, và cả
// khung tra cứu mã phiếu ở Admin > Support Center. Bốn chỗ hiển thị cùng một
// cấu trúc dữ liệu (timeline / replies / notifications do supportEvent.service
// trả về), nên viết bốn bản sẽ là bốn nơi phải sửa mỗi lần thêm một loại sự kiện.
//
// Đặt lên window vì dự án KHÔNG dùng bundler: các script khác nạp sau và đọc
// window.renderSupportTimeline, đúng cách window.escapeHtml đang được dùng.

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    // Biểu tượng theo loại sự kiện. Dữ liệu, không phải if/else - thêm một loại
    // sự kiện chỉ là thêm một dòng ở đây.
    const ICONS = {
        submitted: 'fa-paper-plane',
        status_changed: 'fa-arrows-rotate',
        replied: 'fa-reply',
        note_added: 'fa-lock',
        withdrawn: 'fa-rotate-left',
        notified: 'fa-bell'
    };

    /**
     * Mô tả một dòng timeline.
     *
     * Nhãn chính (event.label) do SERVER đưa xuống, nên client không giữ một bản
     * sao thứ hai của bộ từ vựng trạng thái.
     */
    function describe(event) {
        if (event.eventType === 'status_changed') {
            const from = event.fromStatus ? String(event.fromStatus).replace('_', ' ') : null;
            const to = event.toStatus ? String(event.toStatus).replace('_', ' ') : '';
            return from ? `${from} &rarr; ${to}` : to;
        }
        if (event.eventType === 'notified') {
            const channel = { website: 'Website', email: 'Email', website_email: 'Website + Email' }[event.channel]
                || event.channel || '';
            return event.recipient ? `${esc(channel)} &middot; ${esc(event.recipient)}` : esc(channel);
        }
        return '';
    }

    function eventRow(event) {
        const icon = ICONS[event.eventType] || 'fa-circle';
        const detail = describe(event);

        return `
            <li class="st-item st-item-${esc(event.eventType)}${event.isInternal ? ' is-internal' : ''}">
                <span class="st-icon"><i class="fa-solid ${icon}"></i></span>
                <div class="st-body">
                    <p class="st-label">
                        ${esc(event.label)}
                        ${event.isInternal ? '<span class="st-internal-tag">Internal</span>' : ''}
                    </p>
                    ${detail ? `<p class="st-detail">${detail}</p>` : ''}
                    ${event.message && event.eventType !== 'notified'
                        ? `<p class="st-message">${esc(event.message)}</p>` : ''}
                    <p class="st-meta">
                        ${esc(shortDate(event.createdAt))}${event.actorName ? ` &middot; ${esc(event.actorName)}` : ''}
                    </p>
                </div>
            </li>`;
    }

    /** Lịch sử trả lời - từng câu, theo thứ tự thời gian, KHÔNG sửa được. */
    function repliesHtml(replies) {
        if (!replies || !replies.length) {
            return '<p class="field-hint">No replies yet.</p>';
        }
        return `<ol class="st-replies">${replies.map((r, i) => `
            <li class="st-reply">
                <p class="st-reply-head">
                    Reply ${i + 1}${r.actorName ? ` &middot; ${esc(r.actorName)}` : ''}
                    <span class="st-reply-date">${esc(shortDate(r.createdAt))}</span>
                </p>
                <p class="st-reply-text">${esc(r.message)}</p>
            </li>`).join('')}</ol>`;
    }

    function notificationsHtml(notifications) {
        if (!notifications || !notifications.length) {
            return '<p class="field-hint">No notifications have been sent for this ticket.</p>';
        }
        return `<ul class="st-notifications">${notifications.map(n => `
            <li>
                <span>${esc(n.message || 'Notification')}</span>
                <span class="st-note-channel">${esc(
                    { website: 'Website', email: 'Email', website_email: 'Website + Email' }[n.channel]
                    || n.channel || ''
                )}</span>
                <span class="st-note-date">${esc(shortDate(n.createdAt))}</span>
            </li>`).join('')}</ul>`;
    }

    /**
     * Ba khối của Phần D: Timeline, Reply History, Notification History.
     *
     * `history` là đúng object mà /history và /lookup trả về, nên nơi gọi không
     * phải nắn dữ liệu trước.
     */
    window.renderSupportTimeline = function renderSupportTimeline(history) {
        if (!history) return '';

        const timeline = history.timeline || [];
        const replies = history.replies || [];
        const notifications = history.notifications || [];

        return `
            <div class="st-block">
                <h4 class="st-title"><i class="fa-solid fa-timeline"></i> Timeline</h4>
                ${timeline.length
                    ? `<ul class="st-list">${timeline.map(eventRow).join('')}</ul>`
                    : '<p class="field-hint">No activity recorded yet.</p>'}
            </div>

            <div class="st-block">
                <h4 class="st-title"><i class="fa-solid fa-comments"></i> Reply History</h4>
                ${repliesHtml(replies)}
            </div>

            <div class="st-block">
                <h4 class="st-title"><i class="fa-solid fa-bell"></i> Notification History</h4>
                ${notificationsHtml(notifications)}
            </div>`;
    };

    /** Nạp lịch sử của một phiếu rồi vẽ vào phần tử đích. */
    window.loadSupportTimeline = async function loadSupportTimeline(module, ticketId, target) {
        if (!target) return;
        target.innerHTML = '<p class="text-muted">Loading history…</p>';
        try {
            const res = await fetch(`/api/v1/${module}/${encodeURIComponent(ticketId)}/history`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                target.innerHTML = `<p class="field-hint">${esc(data.message || 'Could not load history.')}</p>`;
                return;
            }
            target.innerHTML = window.renderSupportTimeline(data.data);
        } catch (_) {
            target.innerHTML = '<p class="field-hint">Could not load history.</p>';
        }
    };
})();
