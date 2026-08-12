// public/js/admin-moderation-item.js
// Admin > Moderation Item Detail + Timeline (Epic 1, Sprint C Phần 4).
//
// MỘT trang chi tiết cho MỌI module, dựng hoàn toàn từ Timeline DTO và Module
// DTO. Không có nhánh nào theo tên module.
//
// SỐ LỜI GỌI API:
//   mở trang    -> 2 (timeline của mục, danh mục module để lấy quyền)  - song song
//   một thao tác-> 1 (thao tác) + 1 (nạp lại timeline)
//
// VÌ SAO CẦN LỜI GỌI THỨ HAI: Timeline DTO cố ý không mang `permissions` (nó mô
// tả LỊCH SỬ, không mô tả người xem). Quyền lấy từ Module DTO - vẫn là quyết
// định của backend, chỉ khác endpoint. Trang KHÔNG tự suy ra quyền từ vai trò,
// tên module hay trạng thái vòng đời.

(function () {
    'use strict';

    const UI = window.ModerationUI;
    const esc = UI.esc;

    const root = document.querySelector('.mod-viewport');
    if (!root || !document.getElementById('miTimeline')) return;

    const API = '/api/v1/admin/moderation';
    const entityType = root.dataset.entityType;
    const entityId = root.dataset.entityId;

    const el = id => document.getElementById(id);
    const dom = {
        crumb: el('miCrumb'), title: el('miTitle'), subtitle: el('miSubtitle'),
        notice: el('miNotice'), status: el('miStatus'), content: el('miContent'),
        identity: el('miIdentity'), actions: el('miActions'), actionsHint: el('miActionsHint'),
        timeline: el('miTimeline'), refresh: el('miRefresh')
    };

    let modulePermissions = null;   // Permission DTO của module này
    let moduleMeta = null;          // Module DTO (nhãn, apiBase)
    let currentItem = null;         // Khuôn tối thiểu để dùng lại UI.resolveAction
    let inFlight = false;
    let actionBusy = false;

    // ---------------------------------------------------------------
    // Danh tính
    // ---------------------------------------------------------------
    function field(label, valueHtml) {
        return `<div>
            <span class="detail-label">${esc(label)}</span>
            <span class="detail-value">${valueHtml || '<span class="mod-muted">—</span>'}</span>
        </div>`;
    }

    function renderIdentity(dto) {
        const e = dto.entity;

        // Mục đã bị xoá vĩnh viễn vẫn còn nguyên nhật ký nhưng không còn hàng
        // thật. Nói thẳng ra thay vì hiện một bảng trống không giải thích.
        const missingNote = dto.missing
            ? `<p class="mod-missing-note">
                   This item no longer exists in its module table. Its lifecycle history is
                   kept because the log is append-only.
               </p>`
            : '';

        dom.identity.innerHTML = missingNote + [
            field('Title', e ? esc(e.title || '(untitled)') : '<em>No longer available</em>'),
            field('Module', esc(dto.module.label)),
            field('Identifier', `<code class="mod-code">${esc(dto.entityId)}</code>`),
            field('Owner', e && e.owner && e.owner.id
                ? `<span class="mod-owner-id">${esc(e.owner.id)}</span>` : ''),
            field('Lifecycle state', UI.stateBadge(dto.currentState)),
            field('Publication state', e && e.status ? UI.chip(UI.humanise(e.status)) : ''),
            field('Created', e ? esc(UI.stamp(e.createdAt)) : ''),
            field('Updated', e ? esc(UI.stamp(e.updatedAt)) : ''),
            field('Deleted', e && e.deletedAt ? esc(UI.stamp(e.deletedAt)) : ''),
            field('Subtitle', e && e.subtitle ? esc(e.subtitle) : ''),
            field('Events recorded', UI.num(dto.count)),
            // Trạng thái ghi TRÊN HÀNG của module, đối chiếu với trạng thái đọc
            // từ nhật ký ở trên - hai nguồn lệch nhau là dấu hiệu cần biết.
            field('State on module row', e && e.lifecycleStateOnRow
                ? UI.stateBadge(e.lifecycleStateOnRow) : '')
        ].join('');
    }

    // ---------------------------------------------------------------
    // Hành động
    // ---------------------------------------------------------------
    function renderActions(dto) {
        // Mục không còn hàng thật thì không có gì để thao tác nữa.
        if (dto.missing) {
            dom.actions.innerHTML = UI.emptyState('∅', 'No actions available',
                'This item has already been permanently deleted.');
            dom.actionsHint.textContent = '';
            return;
        }

        currentItem = {
            id: dto.entityId,
            entityType: dto.entityType,
            title: dto.entity ? dto.entity.title : dto.entityId,
            module: moduleMeta ? { label: moduleMeta.displayName, apiBase: moduleMeta.apiBase } : dto.module,
            permissions: modulePermissions || {}
        };

        const actions = UI.actionsFor(currentItem);
        if (!actions.length) {
            dom.actions.innerHTML = UI.emptyState('∅', 'No actions available',
                'The server reports no permitted actions for this item.');
            return;
        }

        dom.actions.innerHTML = actions.map(a => {
            const r = a.resolved;
            if (!r.callable) {
                return `<button type="button" class="mod-act" disabled
                        title="${esc(r.reason || '')}"
                        aria-label="${esc(a.label)} (unavailable)">${esc(a.label)}</button>`;
            }
            return `<button type="button" class="mod-act${a.danger ? ' mod-act-danger' : ''}"
                    data-act="${esc(a.key)}">${esc(a.label)}</button>`;
        }).join('');
    }

    // ---------------------------------------------------------------
    // Timeline - MỘT bộ vẽ cho mọi module
    //
    // Không diễn giải lại sự kiện nào: nhãn, nhóm, trạng thái trước/sau và mốc
    // thời gian in đúng như DTO trả về, theo đúng thứ tự backend đã sắp.
    // ---------------------------------------------------------------
    function renderTimeline(entries) {
        if (!entries || !entries.length) {
            dom.timeline.innerHTML =
                `<li>${UI.emptyState('🕓', 'No lifecycle events',
                    'Nothing has been recorded for this item yet.')}</li>`;
            return;
        }

        dom.timeline.innerHTML = entries.map(row => {
            const transition = (row.lifecycleStateBefore || row.lifecycleState)
                ? `<p class="mod-tl-transition">
                       ${row.lifecycleStateBefore ? UI.stateBadge(row.lifecycleStateBefore) : '<span class="mod-muted">—</span>'}
                       <span class="mod-tl-arrow" aria-hidden="true">→</span>
                       <span class="mod-sr-only">changed to</span>
                       ${row.lifecycleState ? UI.stateBadge(row.lifecycleState) : '<span class="mod-muted">—</span>'}
                   </p>` : '';

            const meta = [
                row.actor && row.actor.role ? UI.chip('by ' + row.actor.role) : '',
                row.actor && row.actor.source ? UI.chip(UI.humanise(row.actor.source)) : '',
                row.category && row.category !== 'transition'
                    ? UI.chip(UI.humanise(row.category), 'mod-chip-warn') : '',
                row.metadata && row.metadata.batchId ? UI.chip('batch') : ''
            ].join('');

            return `<li class="mod-tl-item mod-tl-${esc(row.category || 'transition')}">
                <div class="mod-tl-marker" aria-hidden="true"></div>
                <div class="mod-tl-body">
                    <p class="mod-tl-head">
                        <strong>${esc(row.eventLabel)}</strong>
                        <time datetime="${esc(row.timestamp || '')}">${esc(UI.stamp(row.timestamp))}</time>
                    </p>
                    ${transition}
                    ${row.metadata && row.metadata.reason
                        ? `<p class="mod-tl-reason">${esc(row.metadata.reason)}</p>` : ''}
                    <div class="mod-item-chips">${meta}</div>
                </div>
            </li>`;
        }).join('');
    }

    // ---------------------------------------------------------------
    // Nạp dữ liệu
    // ---------------------------------------------------------------
    function showError(status, body) {
        const info = UI.describeError(status, body);
        dom.content.hidden = true;
        dom.status.className = 'mod-status is-error';
        dom.status.innerHTML = `
            <div class="mod-error">
                <p class="mod-error-title">${esc(info.title)}</p>
                <p class="mod-error-text">${esc(info.text)}</p>
                <div class="mod-error-actions">
                    <button type="button" id="miRetry" class="btn-gold-solid">Try again</button>
                    <a class="btn-gold-outline" href="/admin/moderation/trash">Back to Trash Center</a>
                </div>
            </div>`;
        const retry = el('miRetry');
        if (retry) { retry.addEventListener('click', () => load()); retry.focus(); }
    }

    async function load() {
        if (inFlight) return;
        inFlight = true;
        dom.refresh.disabled = true;
        dom.content.setAttribute('aria-busy', 'true');
        dom.content.hidden = false;
        dom.status.className = 'mod-status is-loading';
        dom.status.textContent = 'Loading item…';

        // Hai nguồn độc lập -> chạy song song. Danh mục module chỉ nạp một lần.
        const [timelineRes, modulesRes] = await Promise.all([
            UI.request(`${API}/timeline/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`),
            modulePermissions ? Promise.resolve(null) : UI.request(`${API}/modules`)
        ]);

        inFlight = false;
        dom.refresh.disabled = false;

        if (!timelineRes.ok) { showError(timelineRes.status, timelineRes.body); return; }

        if (modulesRes) {
            if (!modulesRes.ok) { showError(modulesRes.status, modulesRes.body); return; }
            moduleMeta = modulesRes.body.modules.find(m => m.name === entityType) || null;
            modulePermissions = moduleMeta ? moduleMeta.permissions : null;
        }

        const dto = timelineRes.body;

        dom.status.innerHTML = '';
        dom.status.className = 'mod-status';
        dom.crumb.textContent = dto.module.label;
        dom.title.textContent = dto.entity ? (dto.entity.title || '(untitled)') : 'No longer available';
        dom.subtitle.textContent = `${dto.module.label} · ${dto.entityId}`;
        document.title = `${dom.title.textContent} - Moderation - James Thew`;

        renderIdentity(dto);
        renderActions(dto);
        renderTimeline(dto.entries);
        dom.content.setAttribute('aria-busy', 'false');
    }

    // ---------------------------------------------------------------
    // Thao tác - giống hệt trang hàng đợi, dùng chung moderation-ui.js
    // ---------------------------------------------------------------
    async function runAction(actionKey, button) {
        if (actionBusy || !currentItem) return;

        const action = UI.ACTIONS[actionKey];
        const resolved = UI.resolveAction(currentItem, actionKey);
        if (!resolved.callable) return;

        if (action.confirm) {
            const okToRun = await UI.confirmAction({
                title: action.confirm.title,
                lead: action.confirm.lead,
                detail: `${currentItem.module.label} · ${currentItem.title || currentItem.id}`,
                confirmLabel: action.confirm.confirmLabel,
                danger: action.danger
            });
            if (!okToRun) return;
        }

        actionBusy = true;
        button.disabled = true;
        UI.notice(dom.notice, 'info', `${action.label} in progress…`);

        const res = await UI.request(resolved.url, { method: resolved.method });
        actionBusy = false;

        if (!res.ok) {
            const info = UI.describeError(res.status, res.body);
            UI.notice(dom.notice, 'error', `${info.title}: ${info.text}`);
            await load();
            return;
        }

        UI.notice(dom.notice, 'success', `${action.label} completed.`);
        // Nạp lại từ server: trạng thái thật do backend quyết, không do trang này.
        await load();
    }

    dom.actions.addEventListener('click', event => {
        const button = event.target.closest('button[data-act]');
        if (button) runAction(button.dataset.act, button);
    });

    dom.refresh.addEventListener('click', () => load());

    load();
})();
