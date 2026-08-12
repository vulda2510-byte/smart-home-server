// public/js/admin-moderation.js
// Admin > Moderation Dashboard (Epic 1, Sprint C Phần 3).
//
// MỘT lần gọi API cho CẢ TRANG. Dashboard DTO đã gói sẵn bảy phần - số tổng,
// hai bảng phân bố, sức khoẻ module, hai dòng thời gian và danh mục hàng đợi -
// nên gọi thêm lần nữa chỉ tạo ra hai ảnh chụp ở hai thời điểm khác nhau, và
// hai ô trên cùng màn hình sẽ cộng không khớp.
//
// SCRIPT NÀY KHÔNG TÍNH TOÁN GÌ. Không cộng, không làm tròn, không suy ra phần
// trăm, không tự quyết định module nào "có vấn đề". Mọi con số và mọi nhãn
// trạng thái đều do server đưa xuống; ở đây chỉ có việc vẽ. Đó là điều giữ cho
// trang này không bao giờ trôi khỏi backend mà nó hiển thị.
//
// Trang CHỈ ĐỌC: không có nút khôi phục, xoá hay purge (Trash Center - Phần 4).

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));

    const content = document.getElementById('modContent');
    const statusBox = document.getElementById('modStatus');
    if (!content || !statusBox) return;

    const refreshBtn = document.getElementById('modRefresh');

    const ENDPOINT = '/api/v1/admin/moderation/dashboard';

    // Ảnh chụp đang hiển thị. Giữ lại để mọi phần vẽ từ CÙNG một phản hồi.
    let snapshot = null;
    // Khoá chống gọi trùng: bấm Refresh hai lần liên tiếp chỉ tạo một yêu cầu.
    let inFlight = false;

    // ---------------------------------------------------------------
    // Tiện ích hiển thị
    // ---------------------------------------------------------------

    const setText = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = (value === null || value === undefined) ? '—' : value;
    };

    /** Số nguyên có phân tách hàng nghìn. Không làm tròn, không đổi giá trị. */
    function num(value) {
        const n = Number(value);
        return Number.isFinite(n) ? n.toLocaleString('en-GB') : '—';
    }

    /** 'faq_question' -> 'Faq question'. Chỉ dùng khi server không gửi nhãn. */
    function humanise(value) {
        const raw = String(value || '').replace(/_/g, ' ').trim();
        return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : '—';
    }

    /** Mốc thời gian tuyệt đối, không "3 phút trước" - tránh tự tính lại thời gian. */
    function stamp(iso) {
        if (!iso) return '';
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return '';
        return date.toLocaleString('en-GB', {
            day: 'numeric', month: 'short', year: 'numeric',
            hour: '2-digit', minute: '2-digit'
        });
    }

    function emptyState(icon, title, text) {
        return `
            <div class="empty-state">
                <span class="empty-state-icon" aria-hidden="true">${icon}</span>
                <p class="empty-state-title">${esc(title)}</p>
                <p>${esc(text)}</p>
            </div>`;
    }

    // ---------------------------------------------------------------
    // Bộ vẽ thanh phân bố (Phần 2 và Phần 3 dùng CHUNG)
    //
    // Một sắc độ duy nhất cho mọi thanh: đây là dữ liệu ĐỘ LỚN, không phải dữ
    // liệu danh tính. Tô mỗi thanh một màu sẽ mời người đọc đi tìm ý nghĩa của
    // màu, trong khi không có ý nghĩa nào để tìm.
    //
    // Chiều dài thanh so với thanh LỚN NHẤT trong cùng bảng - đó là tỉ lệ thị
    // giác, và con số thật vẫn in ngay bên cạnh. Trang không bao giờ in ra một
    // phần trăm nào, vì backend không gửi phần trăm nào.
    // ---------------------------------------------------------------
    function renderBars(target, dict, labeller, emptyText) {
        const el = document.getElementById(target);
        if (!el) return;

        const rows = Object.keys(dict || {})
            .map(key => ({ key, label: labeller(key), value: Number(dict[key]) || 0 }))
            .sort((a, b) => b.value - a.value);

        if (!rows.length) {
            el.innerHTML = emptyState('📊', 'Nothing recorded yet', emptyText);
            return;
        }

        const max = rows.reduce((m, r) => Math.max(m, r.value), 0);

        el.innerHTML = `<ul class="mod-bar-list">${rows.map(r => {
            // max = 0 nghĩa là mọi hàng đều bằng 0 -> vẽ rãnh rỗng, không chia 0.
            const width = max > 0 ? Math.round((r.value / max) * 100) : 0;
            return `
                <li class="mod-bar-row">
                    <span class="mod-bar-label">${esc(r.label)}</span>
                    <span class="mod-bar-track" aria-hidden="true">
                        <span class="mod-bar-fill" style="width:${width}%"></span>
                    </span>
                    <span class="mod-bar-value">${num(r.value)}</span>
                </li>`;
        }).join('')}</ul>`;
    }

    // ---------------------------------------------------------------
    // ModerationItemCard - BỘ VẼ DUY NHẤT
    //
    // Một hàm cho MỌI module và cho CẢ HAI dòng thời gian. Không có RecipeCard,
    // TipCard hay ContestCard: ModerationItem đã là một khuôn duy nhất cho cả
    // 11 module (hợp đồng đóng băng ở Phần 2.5), nên vẽ riêng theo module sẽ tạo
    // ra 11 nhánh phải sửa mỗi lần thêm module thứ 12.
    // ---------------------------------------------------------------
    function moderationItemCard(item) {
        const moduleLabel = (item.module && item.module.label) || humanise(item.entityType);
        const eventLabel = (item.event && item.event.label) || humanise(item.eventType);
        const when = stamp(item.event && item.event.occurredAt);

        /**
         * `missing` = còn nhật ký nhưng không còn hàng thật: mục đã bị xoá vĩnh
         * viễn, hoặc bị xoá bằng đường không đi qua engine. Nói thẳng ra thay vì
         * hiện một thẻ trống không giải thích.
         */
        const title = item.missing
            ? 'No longer available'
            : (item.title || '(untitled)');

        const subtitle = item.missing
            ? `${moduleLabel} · ${esc(item.id)}`
            : (item.subtitle || '');

        const stateBadge = item.lifecycleState
            ? `<span class="mod-state mod-state-${esc(item.lifecycleState)}">${esc(humanise(item.lifecycleState))}</span>`
            : '';

        const pubBadge = item.publicationState
            ? `<span class="mod-chip">${esc(humanise(item.publicationState))}</span>`
            : '';

        const actorRole = item.actor && item.actor.role
            ? `<span class="mod-chip">by ${esc(item.actor.role)}</span>`
            : '';

        // Nhóm sự kiện KHÔNG phải 'transition' nghĩa là thao tác đã bị chặn hoặc
        // thất bại - trạng thái không đổi. Đánh dấu rõ để không ai đọc nhầm
        // thành "đã làm xong".
        const blocked = item.eventCategory && item.eventCategory !== 'transition'
            ? `<span class="mod-chip mod-chip-warn">${esc(humanise(item.eventCategory))}</span>`
            : '';

        return `
            <article class="mod-item${item.missing ? ' is-missing' : ''}">
                <header class="mod-item-head">
                    <span class="mod-module-tag">${esc(moduleLabel)}</span>
                    ${stateBadge}
                </header>
                <p class="mod-item-title">${esc(title)}</p>
                ${subtitle ? `<p class="mod-item-sub">${esc(subtitle)}</p>` : ''}
                <p class="mod-item-event">
                    <strong>${esc(eventLabel)}</strong>${when ? ` · <time datetime="${esc(item.event.occurredAt)}">${esc(when)}</time>` : ''}
                </p>
                <div class="mod-item-chips">${pubBadge}${actorRole}${blocked}</div>
            </article>`;
    }

    function renderItemList(target, items, emptyTitle, emptyText) {
        const el = document.getElementById(target);
        if (!el) return;

        if (!items || !items.length) {
            el.innerHTML = emptyState('🗒️', emptyTitle, emptyText);
            return;
        }
        el.innerHTML = items.map(moderationItemCard).join('');
    }

    // ---------------------------------------------------------------
    // Phần 4 - Sức khoẻ module
    // ---------------------------------------------------------------

    /**
     * Huy hiệu sức khoẻ.
     *
     * Màu KHÔNG BAO GIỜ là kênh duy nhất: mỗi huy hiệu luôn có biểu tượng và
     * chữ đi kèm, nên người không phân biệt được màu vẫn đọc được đúng trạng
     * thái. Ba giá trị này do server quyết định - trang không tự xếp hạng.
     */
    const HEALTH_ICON = { idle: '○', clean: '✓', holding: '▣' };

    function healthBadge(health) {
        const key = String(health || '').toLowerCase();
        const icon = HEALTH_ICON[key] || '•';
        return `<span class="mod-health mod-health-${esc(key)}">
                    <span class="mod-health-icon" aria-hidden="true">${icon}</span>${esc(humanise(key))}
                </span>`;
    }

    function renderModules(modules) {
        const body = document.getElementById('modModuleBody');
        if (!body) return;

        if (!modules || !modules.length) {
            body.innerHTML = `<tr><td colspan="6">${emptyState(
                '📦', 'No modules registered', 'The Moderation registry returned no modules.'
            )}</td></tr>`;
            return;
        }

        body.innerHTML = modules.map(m => {
            const actions = (m.supportedActions || []);
            const support = actions.length
                ? actions.map(a => `<span class="mod-chip">${esc(humanise(a))}</span>`).join('')
                : '<span class="mod-chip mod-chip-muted">None</span>';

            return `
                <tr>
                    <th scope="row" class="mod-module-cell">
                        <span class="mod-module-name">${esc(m.displayName)}</span>
                        <span class="mod-module-key">${esc(m.name)}</span>
                    </th>
                    <td>${healthBadge(m.health)}</td>
                    <td class="mod-num">${num(m.counts.total)}</td>
                    <td class="mod-num">${num(m.counts.trash)}</td>
                    <td class="mod-num">${num(m.counts.archived)}</td>
                    <td><div class="mod-item-chips">${support}</div></td>
                </tr>`;
        }).join('');
    }

    // ---------------------------------------------------------------
    // Phần 7 - Danh mục hàng đợi
    //
    // Trang hàng đợi thuộc Trash Center (Phần 4) và chưa tồn tại. Vẽ liên kết
    // trỏ tới trang chưa có sẽ là liên kết chết, nên các thẻ ở đây cố ý KHÔNG
    // điều hướng và tự nói ra điều đó.
    // ---------------------------------------------------------------
    function renderQueues(queues) {
        const el = document.getElementById('modQueues');
        if (!el) return;

        if (!queues || !queues.length) {
            el.innerHTML = emptyState('📥', 'No queues declared', 'The backend returned no queues.');
            return;
        }

        el.innerHTML = queues.map(q => {
            const states = (q.states && q.states.length)
                ? q.states.map(s => `<span class="mod-chip">${esc(humanise(s))}</span>`).join('')
                : `<span class="mod-chip mod-chip-muted">${esc(humanise(q.kind))} feed</span>`;

            return `
                <div class="mod-queue-tile" aria-disabled="true">
                    <span class="mod-queue-name">${esc(q.label)}</span>
                    <div class="mod-item-chips">${states}</div>
                    <span class="mod-queue-note">Screen arrives with the Trash Center</span>
                </div>`;
        }).join('');
    }

    // ---------------------------------------------------------------
    // Vẽ toàn trang từ MỘT ảnh chụp
    // ---------------------------------------------------------------
    function render(data) {
        const summary = data.summary || {};

        // Phần 1 - lấy thẳng, không cộng lại.
        setText('modTracked', num(summary.trackedEntities));
        setText('modModulesTracked', num(summary.modulesTracked));
        setText('modTrash', num(summary.trash));
        setText('modArchived', num(summary.archived));
        setText('modRecentLifecycleCount', num((data.recentLifecycle || []).length));
        setText('modRecentActivityCount', num((data.recentActivity || []).length));

        // Phần 2 & 3
        renderBars('modLifecycleDist', summary.byLifecycleState, humanise,
            'No item has entered the lifecycle yet.');
        renderBars('modCategoryDist', summary.byEventCategory, humanise,
            'No lifecycle event has been recorded yet.');

        // Phần 4
        renderModules(data.moduleHealth);

        // Phần 5 & 6 - CÙNG một bộ vẽ thẻ.
        renderItemList('modRecentActivity', data.recentActivity,
            'No activity yet', 'Lifecycle state changes will appear here.');
        renderItemList('modRecentLifecycle', data.recentLifecycle,
            'No lifecycle events yet', 'Every recorded event will appear here.');

        // Phần 7
        renderQueues(data.queueSummary);

        content.setAttribute('aria-busy', 'false');
    }

    // ---------------------------------------------------------------
    // Trạng thái tải / lỗi / không đủ quyền
    // ---------------------------------------------------------------

    function clearStatus() {
        statusBox.innerHTML = '';
        statusBox.className = 'mod-status';
    }

    function showLoading() {
        statusBox.className = 'mod-status is-loading';
        statusBox.textContent = 'Loading moderation data…';
        content.setAttribute('aria-busy', 'true');
    }

    /**
     * Khối lỗi kèm nút Thử lại.
     *
     * KHÔNG ghi gì ra console: một trang quản trị mở suốt ngày sẽ biến console
     * thành bãi rác, và lỗi đã hiển thị ngay trên màn hình cho đúng người cần
     * thấy nó rồi.
     */
    function showError(title, message, retryable) {
        statusBox.className = 'mod-status is-error';
        statusBox.innerHTML = `
            <div class="mod-error">
                <p class="mod-error-title">${esc(title)}</p>
                <p class="mod-error-text">${esc(message)}</p>
                ${retryable ? '<button type="button" id="modRetry" class="btn-gold-solid">Try again</button>' : ''}
            </div>`;

        content.setAttribute('aria-busy', 'false');
        content.hidden = true;

        const retry = document.getElementById('modRetry');
        if (retry) {
            retry.addEventListener('click', load);
            retry.focus();
        }
    }

    // ---------------------------------------------------------------
    // Nạp dữ liệu - MỘT yêu cầu, có khoá chống gọi trùng
    // ---------------------------------------------------------------
    async function load() {
        if (inFlight) return;
        inFlight = true;
        if (refreshBtn) refreshBtn.disabled = true;

        content.hidden = false;
        showLoading();

        try {
            const res = await fetch(ENDPOINT, { headers: { Accept: 'application/json' } });

            /**
             * Quyền do backend quyết (401/403). Trang KHÔNG tự kiểm tra vai trò
             * người dùng lần nữa - hai nơi cùng quyết định một quy tắc là hai
             * nơi có thể quyết định khác nhau.
             */
            if (res.status === 401) {
                showError('Session expired',
                    'Please sign in again to view the Moderation Dashboard.', false);
                return;
            }
            if (res.status === 403) {
                showError('Not available for your account',
                    'The Moderation Dashboard is restricted to administrators.', false);
                return;
            }

            const body = await res.json().catch(() => null);

            if (!res.ok || !body || !body.success) {
                showError('Could not load the dashboard',
                    (body && body.message) || `The server responded with status ${res.status}.`,
                    true);
                return;
            }

            snapshot = body;
            clearStatus();
            render(snapshot);
        } catch (error) {
            // Mất mạng / bị huỷ giữa chừng. Vẫn là lỗi thử lại được.
            showError('Could not reach the server',
                'Check your connection and try again.', true);
        } finally {
            inFlight = false;
            if (refreshBtn) refreshBtn.disabled = false;
        }
    }

    if (refreshBtn) refreshBtn.addEventListener('click', load);

    // Một lần nạp khi mở trang. Không có bộ đếm giờ tự làm mới: trang này không
    // phải bảng theo dõi thời gian thực, và tự gọi lại nền là đúng cách để tạo
    // ra những yêu cầu không ai yêu cầu.
    load();
})();
