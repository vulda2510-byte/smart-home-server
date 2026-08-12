// public/js/admin-faq.js
// Admin > FAQ Management (Sprint 8, Phần 2).
//
// MỘT script cho cả hai bảng của module: Published FAQ và Question Queue. Chúng
// là hai giai đoạn của cùng một luồng và dùng chung thẻ thống kê, nên tách làm
// hai script sẽ phải nạp số liệu hai lần và dễ trôi khỏi nhau.
//
// Quyền admin do authorize('admin') ở tầng route và assertIsAdmin ở tầng service
// quyết định; script này chỉ vẽ và gọi API. Nút đổi trạng thái nào hiện ra là do
// LUỒNG TRẠNG THÁI server trả về (allowedNextStatuses), không phải một bản sao
// quy tắc viết lại ở đây.

(function () {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => String(v || ''));

    const faqBody = document.getElementById('faqBody');
    if (!faqBody) return;

    const LIMIT = 20;

    // ---------------------------------------------------------------
    // Chuyển bảng
    // ---------------------------------------------------------------
    const panels = {
        faqs: document.getElementById('faqPanelFaqs'),
        questions: document.getElementById('faqPanelQuestions')
    };

    document.querySelectorAll('.faq-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.faq-tab').forEach(t => t.classList.remove('is-active'));
            tab.classList.add('is-active');
            Object.entries(panels).forEach(([key, el]) => { el.hidden = key !== tab.dataset.tab; });
            // Nạp lại bảng vừa mở: số liệu có thể đã đổi vì thao tác ở bảng kia
            // (ví dụ chuyển một câu hỏi thành FAQ nháp).
            if (tab.dataset.tab === 'questions') loadQuestions();
            else loadFaqs();
        });
    });

    // ---------------------------------------------------------------
    // Thống kê + cấu hình
    // ---------------------------------------------------------------
    const listHtml = (items, render) => (items && items.length)
        ? items.map(render).join('')
        : '<li><span>No data yet</span><strong>—</strong></li>';

    async function loadSummary() {
        try {
            const res = await fetch('/api/v1/faq/admin/summary');
            const data = await res.json();
            if (!res.ok || !data.success) return;

            const { faq, questions } = data.data;

            document.getElementById('faqStatPublished').textContent = faq.published;
            document.getElementById('faqStatDraft').textContent = faq.draft;
            document.getElementById('faqStatHidden').textContent = faq.hidden;
            document.getElementById('faqStatArchived').textContent = faq.archived;
            document.getElementById('faqStatPending').textContent = questions.pending;
            document.getElementById('faqStatNeedReview').textContent = questions.needReview;

            document.getElementById('faqTopAsked').innerHTML = listHtml(questions.topAsked,
                q => `<li><span>${esc(q.title)}</span><strong>${q.timesAsked}&times;</strong></li>`);

            document.getElementById('faqMostViewed').innerHTML = listHtml(faq.mostViewed,
                f => `<li><span>${esc(f.title)}</span><strong>${f.viewCount}</strong></li>`);

            // Tỷ lệ đi kèm SỐ PHIẾU: "100%" từ một phiếu và "92%" từ 200 phiếu
            // không nói cùng một điều, nên hiện mỗi phần trăm sẽ gây hiểu nhầm.
            const helpful = f => `<li><span>${esc(f.title)}</span><strong>${f.helpfulPercentage}% `
                + `<span class="text-muted">(${f.helpfulCount + f.notHelpfulCount})</span></strong></li>`;
            document.getElementById('faqMostHelpful').innerHTML = listHtml(faq.mostHelpful, helpful);
            document.getElementById('faqLeastHelpful').innerHTML = listHtml(faq.leastHelpful, helpful);
        } catch (_) { /* thẻ giữ nguyên dấu — */ }
    }

    const thresholdInput = document.getElementById('faqThreshold');
    const autoDraftSelect = document.getElementById('faqAutoDraft');
    const autoAnswerInput = document.getElementById('faqAutoAnswer');
    const settingsHint = document.getElementById('faqSettingsHint');

    async function loadSettings() {
        try {
            const res = await fetch('/api/v1/faq/settings');
            const data = await res.json();
            if (!res.ok || !data.success) return;
            thresholdInput.value = data.data.duplicateThreshold;
            autoDraftSelect.value = String(data.data.autoDraftEnabled);
            autoAnswerInput.value = data.data.autoDraftAnswer;
        } catch (_) { /* để trống */ }
    }

    document.getElementById('faqSettingsSave').addEventListener('click', async () => {
        settingsHint.textContent = 'Saving…';
        try {
            const res = await fetch('/api/v1/faq/settings', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    duplicateThreshold: Number(thresholdInput.value),
                    autoDraftEnabled: autoDraftSelect.value === 'true',
                    autoDraftAnswer: autoAnswerInput.value.trim()
                })
            });
            const data = await res.json();
            settingsHint.textContent = (!res.ok || !data.success)
                ? (data.message || 'Could not save.')
                : 'Saved.';
            if (res.ok && data.success) loadSummary();
        } catch (_) {
            settingsHint.textContent = 'Could not save.';
        }
    });

    // ===============================================================
    // BẢNG 1 - PUBLISHED FAQ
    // ===============================================================
    const faqFilters = {
        search: document.getElementById('faqSearch'),
        status: document.getElementById('faqFilterStatus'),
        category: document.getElementById('faqFilterCategory'),
        ruleType: document.getElementById('faqFilterRuleType'),
        sort: document.getElementById('faqFilterSort')
    };
    const faqShown = document.getElementById('faqShown');
    const faqPagination = document.getElementById('faqPagination');
    const faqSelectAll = document.getElementById('faqSelectAll');
    const faqBulkApply = document.getElementById('faqBulkApply');
    const faqSelectedCount = document.getElementById('faqSelectedCount');
    let faqPage = 1;
    let faqSearchTimer = null;

    function faqRowHtml(item) {
        // Tỷ lệ null nghĩa là CHƯA AI bầu - hiện dấu gạch thay vì 0%, vì 0% sẽ bị
        // đọc thành "không ai thấy hữu ích".
        const helpful = item.helpfulPercentage === null
            ? '<span class="text-muted">—</span>'
            : `${item.helpfulPercentage}% <span class="text-muted">(${item.helpfulCount + item.notHelpfulCount})</span>`;

        return `
            <tr data-id="${esc(item.id)}">
                <td><input type="checkbox" class="faq-select" value="${esc(item.id)}" aria-label="Select ${esc(item.title)}"></td>
                <td>
                    ${esc(item.title)}
                    ${item.isAutoGenerated ? '<span class="faq-auto-badge">Auto</span>' : ''}
                </td>
                <td>${esc(item.categoryLabel)}</td>
                <td><span class="faq-status faq-status-${esc(item.status)}">${esc(item.statusLabel)}</span></td>
                <td>${helpful}</td>
                <td>${item.viewCount}</td>
                <td>${esc(shortDate(item.updatedAt))}</td>
                <td><button type="button" class="btn-gold-outline" data-act="edit" data-id="${esc(item.id)}">Edit</button></td>
            </tr>`;
    }

    function renderPagination(container, count, current, onPage) {
        const pages = Math.ceil(count / LIMIT);
        if (pages <= 1) { container.innerHTML = ''; return; }
        let html = '';
        for (let p = 1; p <= pages; p++) {
            html += `<button type="button" class="${p === current ? 'btn-gold-solid' : 'btn-gold-outline'}" data-page="${p}">${p}</button>`;
        }
        container.innerHTML = html;
        container.onclick = (event) => {
            const b = event.target.closest('[data-page]');
            if (b) onPage(parseInt(b.dataset.page, 10) || 1);
        };
    }

    async function loadFaqs() {
        faqBody.innerHTML = '<tr><td colspan="8" class="text-center text-muted">Loading FAQ…</td></tr>';
        try {
            const params = new URLSearchParams({ page: String(faqPage), limit: String(LIMIT) });
            Object.entries(faqFilters).forEach(([key, el]) => {
                const v = (el.value || '').trim();
                if (v) params.set(key, v);
            });

            const res = await fetch(`/api/v1/faq/admin?${params.toString()}`);
            const data = await res.json();

            if (!res.ok || !data.success) {
                faqBody.innerHTML = `<tr><td colspan="8" class="text-center text-muted">${esc(data.message || 'Could not load FAQ')}</td></tr>`;
                faqPagination.innerHTML = '';
                return;
            }

            faqShown.textContent = `${data.rows.length} of ${data.count}`;
            faqBody.innerHTML = data.rows.length
                ? data.rows.map(faqRowHtml).join('')
                : '<tr><td colspan="8" class="text-center text-muted">Nothing matches these filters</td></tr>';
            renderPagination(faqPagination, data.count, faqPage, p => { faqPage = p; loadFaqs(); });
            syncFaqSelection();
        } catch (_) {
            faqBody.innerHTML = '<tr><td colspan="8" class="text-center text-muted">Could not load FAQ</td></tr>';
        }
    }

    function faqSelectedIds() {
        return Array.from(faqBody.querySelectorAll('.faq-select:checked')).map(el => el.value);
    }

    function syncFaqSelection() {
        const ids = faqSelectedIds();
        faqBulkApply.disabled = ids.length === 0;
        faqSelectedCount.textContent = ids.length
            ? `${ids.length} row${ids.length > 1 ? 's' : ''} selected`
            : 'No rows selected';
        const all = faqBody.querySelectorAll('.faq-select');
        faqSelectAll.checked = all.length > 0 && ids.length === all.length;
    }

    faqSelectAll.addEventListener('change', () => {
        faqBody.querySelectorAll('.faq-select').forEach(el => { el.checked = faqSelectAll.checked; });
        syncFaqSelection();
    });
    faqBody.addEventListener('change', (e) => {
        if (e.target.classList.contains('faq-select')) syncFaqSelection();
    });

    faqBulkApply.addEventListener('click', async () => {
        const ids = faqSelectedIds();
        if (!ids.length) return;
        const action = document.getElementById('faqBulkAction').value;
        if (!window.confirm(`Are you sure you want to ${action} ${ids.length} FAQ${ids.length > 1 ? 's' : ''}?`)) return;

        faqBulkApply.disabled = true;
        try {
            const res = await fetch('/api/v1/faq/bulk', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids, action })
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                window.alert(data.message || 'The bulk action could not be applied.');
                return;
            }
            // Nói rõ số bị BỎ QUA: xuất bản hàng loạt bỏ qua mục chưa có câu trả
            // lời, và im lặng ở đây sẽ khiến admin tưởng mọi thứ đã lên trang.
            if (data.data.skipped) {
                window.alert(`${data.data.affected} published. `
                    + `${data.data.skipped} skipped because they have no answer yet.`);
            }
            faqSelectAll.checked = false;
            reloadAll();
        } catch (_) {
            window.alert('The bulk action could not be applied.');
        } finally {
            syncFaqSelection();
        }
    });

    faqFilters.search.addEventListener('input', () => {
        clearTimeout(faqSearchTimer);
        faqSearchTimer = setTimeout(() => { faqPage = 1; loadFaqs(); }, 300);
    });
    Object.entries(faqFilters).filter(([k]) => k !== 'search')
        .forEach(([, el]) => el.addEventListener('change', () => { faqPage = 1; loadFaqs(); }));
    document.getElementById('faqReset').addEventListener('click', () => {
        Object.values(faqFilters).forEach(el => { el.value = ''; });
        faqFilters.sort.value = 'recent';
        faqPage = 1;
        loadFaqs();
    });

    // ---------------------------------------------------------------
    // Soạn thảo FAQ
    // ---------------------------------------------------------------
    const editor = document.getElementById('faqEditor');
    const editorId = document.getElementById('faqEditorId');
    const editorResult = document.getElementById('faqEditorResult');
    const statusButtons = {
        published: document.getElementById('faqEditorPublish'),
        draft: document.getElementById('faqEditorUnpublish'),
        hidden: document.getElementById('faqEditorHide'),
        archived: document.getElementById('faqEditorArchive')
    };
    const deleteBtn = document.getElementById('faqEditorDelete');

    function showEditorResult(message, isError) {
        editorResult.textContent = message;
        editorResult.className = `form-feedback ${isError ? 'is-error' : 'is-success'}`;
    }

    function openEditor(faq) {
        editor.hidden = false;
        showEditorResult('', false);

        document.getElementById('faqEditorTitle').textContent = faq ? 'Edit FAQ' : 'New FAQ';
        editorId.value = faq ? faq.id : '';
        document.getElementById('faqEditorTitleInput').value = faq ? faq.title : '';
        document.getElementById('faqEditorQuestion').value = faq ? faq.question : '';
        document.getElementById('faqEditorAnswer').value = faq && faq.answer ? faq.answer : '';
        document.getElementById('faqEditorCategory').value = faq ? faq.category : 'general';
        document.getElementById('faqEditorRuleType').value = faq && faq.relatedRuleType ? faq.relatedRuleType : '';

        // Nút đổi trạng thái hiện đúng những gì SERVER cho phép từ trạng thái
        // hiện tại - không có bản sao luồng trạng thái ở client.
        const allowed = faq ? (faq.allowedNextStatuses || []) : [];
        Object.entries(statusButtons).forEach(([status, btn]) => {
            btn.hidden = !allowed.includes(status);
        });
        deleteBtn.hidden = !faq;

        editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    document.getElementById('faqNewBtn').addEventListener('click', () => openEditor(null));
    document.getElementById('faqEditorClose').addEventListener('click', () => { editor.hidden = true; });

    document.getElementById('faqEditorSave').addEventListener('click', async () => {
        const id = editorId.value;
        const payload = {
            title: document.getElementById('faqEditorTitleInput').value.trim(),
            question: document.getElementById('faqEditorQuestion').value.trim(),
            answer: document.getElementById('faqEditorAnswer').value.trim(),
            category: document.getElementById('faqEditorCategory').value,
            relatedRuleType: document.getElementById('faqEditorRuleType').value || null
        };

        try {
            const res = await fetch(id ? `/api/v1/faq/${encodeURIComponent(id)}` : '/api/v1/faq', {
                method: id ? 'PATCH' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                showEditorResult(data.message || 'The FAQ could not be saved.', true);
                return;
            }
            showEditorResult(data.message || 'Saved.', false);
            openEditor(data.data);
            reloadAll();
        } catch (_) {
            showEditorResult('The FAQ could not be saved.', true);
        }
    });

    Object.entries(statusButtons).forEach(([status, btn]) => {
        btn.addEventListener('click', async () => {
            const id = editorId.value;
            if (!id) return;
            try {
                const res = await fetch(`/api/v1/faq/${encodeURIComponent(id)}/status`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status })
                });
                const data = await res.json();
                if (!res.ok || !data.success) {
                    showEditorResult(data.message || 'The status could not be changed.', true);
                    return;
                }
                showEditorResult(data.message, false);
                openEditor(data.data);
                reloadAll();
            } catch (_) {
                showEditorResult('The status could not be changed.', true);
            }
        });
    });

    deleteBtn.addEventListener('click', async () => {
        const id = editorId.value;
        if (!id || deleteBtn.disabled) return;
        deleteBtn.disabled = true;
        const confirmed = await window.LifecycleUI.confirmAction({
            title: 'Delete this FAQ?',
            lead: 'This FAQ will be moved to Trash and removed from the public page.',
            detail: 'It is not permanently deleted immediately - it can still be restored afterwards.',
            confirmLabel: 'Delete FAQ',
            danger: true
        });
        if (!confirmed) { deleteBtn.disabled = false; return; }
        try {
            const res = await fetch(`/api/v1/faq/${encodeURIComponent(id)}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok || !data.success) {
                showEditorResult(data.message || 'The FAQ could not be deleted.', true);
                return;
            }
            editor.hidden = true;
            reloadAll();
        } catch (_) {
            showEditorResult('The FAQ could not be deleted.', true);
        } finally {
            deleteBtn.disabled = false;
        }
    });

    faqBody.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-act="edit"]');
        if (!button) return;
        button.disabled = true;
        try {
            const res = await fetch(`/api/v1/faq/admin/${encodeURIComponent(button.dataset.id)}`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                window.alert(data.message || 'Could not load this FAQ.');
                return;
            }
            openEditor(data.data);
        } finally {
            button.disabled = false;
        }
    });

    // ===============================================================
    // BẢNG 2 - QUESTION QUEUE
    // ===============================================================
    const qBody = document.getElementById('qBody');
    const qFilters = {
        search: document.getElementById('qSearch'),
        status: document.getElementById('qFilterStatus'),
        category: document.getElementById('qFilterCategory'),
        sender: document.getElementById('qFilterSender'),
        sort: document.getElementById('qFilterSort')
    };
    const qShown = document.getElementById('qShown');
    const qPagination = document.getElementById('qPagination');
    const qSelectAll = document.getElementById('qSelectAll');
    const qBulkApply = document.getElementById('qBulkApply');
    const qSelectedCount = document.getElementById('qSelectedCount');
    const qDetail = document.getElementById('qDetail');
    const qDetailBody = document.getElementById('qDetailBody');
    let qPage = 1;
    let qSearchTimer = null;
    let currentThreshold = 10;

    function qRowHtml(item) {
        // Tô đậm những nhóm đã chạm ngưỡng - đây là thứ admin cần thấy trước tiên.
        const hot = item.timesAsked >= currentThreshold;
        return `
            <tr data-id="${esc(item.id)}">
                <td><input type="checkbox" class="q-select" value="${esc(item.id)}" aria-label="Select ${esc(item.ticketNumber)}"></td>
                <td><code>${esc(item.ticketNumber)}</code></td>
                <td>${esc(item.title)}</td>
                <td>${esc(item.categoryLabel)}</td>
                <td><span class="faq-times-asked${hot ? ' is-hot' : ''}">${item.timesAsked}</span></td>
                <td><span class="faq-status faq-qstatus-${esc(item.status)}">${esc(item.statusLabel)}</span></td>
                <td>${esc(item.sender.name)} <span class="fb-sender-type">${item.isGuest ? 'Guest' : 'Member'}</span></td>
                <td>${esc(shortDate(item.createdAt))}</td>
                <td><button type="button" class="btn-gold-outline" data-act="view" data-id="${esc(item.id)}">Review</button></td>
            </tr>`;
    }

    async function loadQuestions() {
        qBody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Loading questions…</td></tr>';
        try {
            const params = new URLSearchParams({ page: String(qPage), limit: String(LIMIT) });
            Object.entries(qFilters).forEach(([key, el]) => {
                const v = (el.value || '').trim();
                if (v) params.set(key, v);
            });

            const res = await fetch(`/api/v1/faq/questions/admin?${params.toString()}`);
            const data = await res.json();

            if (!res.ok || !data.success) {
                qBody.innerHTML = `<tr><td colspan="9" class="text-center text-muted">${esc(data.message || 'Could not load questions')}</td></tr>`;
                return;
            }

            qShown.textContent = `${data.rows.length} of ${data.count}`;
            qBody.innerHTML = data.rows.length
                ? data.rows.map(qRowHtml).join('')
                : '<tr><td colspan="9" class="text-center text-muted">Nothing matches these filters</td></tr>';
            renderPagination(qPagination, data.count, qPage, p => { qPage = p; loadQuestions(); });
            syncQSelection();
        } catch (_) {
            qBody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Could not load questions</td></tr>';
        }
    }

    function qSelectedIds() {
        return Array.from(qBody.querySelectorAll('.q-select:checked')).map(el => el.value);
    }

    function syncQSelection() {
        const ids = qSelectedIds();
        qBulkApply.disabled = ids.length === 0;
        qSelectedCount.textContent = ids.length
            ? `${ids.length} row${ids.length > 1 ? 's' : ''} selected`
            : 'No rows selected';
        const all = qBody.querySelectorAll('.q-select');
        qSelectAll.checked = all.length > 0 && ids.length === all.length;
    }

    qSelectAll.addEventListener('change', () => {
        qBody.querySelectorAll('.q-select').forEach(el => { el.checked = qSelectAll.checked; });
        syncQSelection();
    });
    qBody.addEventListener('change', (e) => {
        if (e.target.classList.contains('q-select')) syncQSelection();
    });

    qBulkApply.addEventListener('click', async () => {
        const ids = qSelectedIds();
        if (!ids.length) return;
        const action = document.getElementById('qBulkAction').value;
        if (!window.confirm(`Are you sure you want to ${action} ${ids.length} question${ids.length > 1 ? 's' : ''}?`)) return;

        qBulkApply.disabled = true;
        try {
            const res = await fetch('/api/v1/faq/questions/bulk', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids, action })
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                window.alert(data.message || 'The bulk action could not be applied.');
                return;
            }
            qSelectAll.checked = false;
            reloadAll();
        } catch (_) {
            window.alert('The bulk action could not be applied.');
        } finally {
            syncQSelection();
        }
    });

    qFilters.search.addEventListener('input', () => {
        clearTimeout(qSearchTimer);
        qSearchTimer = setTimeout(() => { qPage = 1; loadQuestions(); }, 300);
    });
    Object.entries(qFilters).filter(([k]) => k !== 'search')
        .forEach(([, el]) => el.addEventListener('change', () => { qPage = 1; loadQuestions(); }));
    document.getElementById('qReset').addEventListener('click', () => {
        Object.values(qFilters).forEach(el => { el.value = ''; });
        qFilters.sort.value = 'newest';
        qPage = 1;
        loadQuestions();
    });

    // ---------------------------------------------------------------
    // Chi tiết câu hỏi
    // ---------------------------------------------------------------
    function qDetailHtml(item) {
        const fact = (label, value) =>
            `<dt>${esc(label)}</dt><dd>${value === null || value === undefined || value === '' ? '—' : esc(value)}</dd>`;

        const statusButtonsHtml = (item.allowedNextStatuses || [])
            .map(s => `<button type="button" class="btn-gold-outline" data-act="qstatus" data-id="${esc(item.id)}" data-status="${esc(s)}">Move to ${esc(s.replace('_', ' '))}</button>`)
            .join('');

        const duplicates = (item.duplicates && item.duplicates.length)
            ? `<ul class="fb-distribution">${item.duplicates.map(d =>
                `<li><span>${esc(d.title)} <span class="text-muted">${esc(d.sender.name)}</span></span><strong>${esc(shortDate(d.createdAt))}</strong></li>`).join('')}</ul>`
            : '<p class="field-hint">No duplicates have been grouped into this question.</p>';

        // Khối chuyển đổi đổi hẳn nội dung tuỳ theo đã có bản nháp hay chưa -
        // hiện nút "Convert" trên một câu hỏi đã có nháp sẽ dẫn tới lỗi 409.
        const convert = item.draftFaqId
            ? `<p class="field-hint">
                   A FAQ draft already exists for this topic
                   (status: ${esc(item.draftFaqStatus)}).
                   Edit and publish it from the Published FAQ tab.
               </p>`
            : `<div class="form-group">
                   <label class="admin-field-label" for="qConvertAnswer">Answer for the new FAQ draft</label>
                   <textarea id="qConvertAnswer" rows="4" maxlength="50000"
                             placeholder="Leave empty to use the automatic placeholder answer."></textarea>
                   <div class="form-actions">
                       <button type="button" class="btn-gold-solid" data-act="convert" data-id="${esc(item.id)}">
                           Convert to FAQ draft
                       </button>
                   </div>
               </div>`;

        return `
            <div class="fb-detail-head">
                <span class="faq-status faq-qstatus-${esc(item.status)}">${esc(item.statusLabel)}</span>
                <code>${esc(item.ticketNumber)}</code>
                <span class="faq-times-asked">${item.timesAsked}&times; asked</span>
            </div>

            <h4 class="ct-detail-subject">${esc(item.title)}</h4>
            <p class="fb-detail-message">${esc(item.question)}</p>

            <div class="form-row-2">
                <dl class="about-facts">
                    ${fact('Sender', item.sender.name)}
                    ${fact('Type', item.isGuest ? 'Guest' : 'Member')}
                    ${fact('Email', item.sender.email)}
                    ${fact('Category', item.categoryLabel)}
                    ${fact('Asked', shortDate(item.createdAt))}
                </dl>
                <dl class="about-facts">
                    ${fact('IP address', item.technical.ipAddress)}
                    ${fact('Reviewed by', item.reviewedBy)}
                    ${fact('Draft FAQ', item.draftFaqId ? item.draftFaqStatus : null)}
                </dl>
            </div>

            <div class="form-group">
                <span class="admin-field-label">Grouped duplicates</span>
                ${duplicates}
            </div>

            <div class="form-group">
                <label class="admin-field-label" for="qDetailNote">
                    Internal note (never shown to the user)
                </label>
                <textarea id="qDetailNote" rows="3" maxlength="20000">${esc(item.adminNote || '')}</textarea>
                <div class="form-actions">
                    <button type="button" class="btn-gold-outline" data-act="qnote" data-id="${esc(item.id)}">Save note</button>
                </div>
            </div>

            ${convert}

            <div class="form-group">
                <label class="admin-field-label" for="qMergeTarget">Merge into another question</label>
                <input type="text" id="qMergeTarget" maxlength="100"
                       placeholder="Paste the primary question id to merge this one into">
                <p class="field-hint">
                    This question becomes a duplicate of the target, and its ask count is
                    carried over.
                </p>
                <div class="form-actions">
                    <button type="button" class="btn-gold-outline" data-act="qmerge" data-id="${esc(item.id)}">Merge</button>
                </div>
            </div>

            <div class="form-group">
                <span class="admin-field-label">Status</span>
                <div class="fb-actions">${statusButtonsHtml || '<span class="field-hint">No further status change is available.</span>'}</div>
            </div>

            <div class="form-actions">
                <button type="button" class="btn-danger-outline" data-act="qdelete" data-id="${esc(item.id)}">Delete question</button>
            </div>`;
    }

    async function openQuestion(id) {
        qDetail.hidden = false;
        qDetailBody.innerHTML = '<p class="text-muted">Loading…</p>';
        qDetail.scrollIntoView({ behavior: 'smooth', block: 'start' });
        try {
            const res = await fetch(`/api/v1/faq/questions/admin/${encodeURIComponent(id)}`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                qDetailBody.innerHTML = `<p class="text-muted">${esc(data.message || 'Could not load this question')}</p>`;
                return;
            }
            qDetailBody.innerHTML = qDetailHtml(data.data);
        } catch (_) {
            qDetailBody.innerHTML = '<p class="text-muted">Could not load this question</p>';
        }
    }

    document.getElementById('qDetailClose').addEventListener('click', () => { qDetail.hidden = true; });

    qBody.addEventListener('click', (event) => {
        const button = event.target.closest('[data-act="view"]');
        if (button) openQuestion(button.dataset.id);
    });

    async function send(url, options, okMessage) {
        try {
            const res = await fetch(url, options);
            const data = await res.json();
            if (!res.ok || !data.success) {
                window.alert(data.message || 'The action could not be completed.');
                return null;
            }
            if (okMessage) window.alert(data.message || okMessage);
            return data;
        } catch (_) {
            window.alert('The action could not be completed.');
            return null;
        }
    }

    qDetailBody.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-act]');
        if (!button) return;
        const id = button.dataset.id;
        const act = button.dataset.act;
        button.disabled = true;

        try {
            if (act === 'qstatus') {
                const done = await send(`/api/v1/faq/questions/${encodeURIComponent(id)}/status`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status: button.dataset.status })
                });
                if (done) { await openQuestion(id); reloadAll(); }
                return;
            }

            if (act === 'qnote') {
                await send(`/api/v1/faq/questions/${encodeURIComponent(id)}/note`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ note: document.getElementById('qDetailNote').value })
                }, 'Internal note saved.');
                return;
            }

            if (act === 'convert') {
                const answer = document.getElementById('qConvertAnswer').value.trim();
                const done = await send(`/api/v1/faq/questions/${encodeURIComponent(id)}/convert`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ answer: answer || undefined })
                }, 'FAQ draft created.');
                if (done) { await openQuestion(id); reloadAll(); }
                return;
            }

            if (act === 'qmerge') {
                const targetId = document.getElementById('qMergeTarget').value.trim();
                if (!targetId) { window.alert('Enter the id of the question to merge into.'); return; }
                const done = await send(`/api/v1/faq/questions/${encodeURIComponent(id)}/merge`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ targetId })
                }, 'Questions merged.');
                if (done) { qDetail.hidden = true; reloadAll(); }
                return;
            }

            if (act === 'qdelete') {
                const confirmed = await window.LifecycleUI.confirmAction({
                    title: 'Delete this question?',
                    lead: 'This question will be moved to Trash and hidden from the queue.',
                    detail: 'It is not erased - it can still be restored afterwards.',
                    confirmLabel: 'Delete question',
                    danger: true
                });
                if (!confirmed) return;
                const done = await send(`/api/v1/faq/questions/${encodeURIComponent(id)}`, { method: 'DELETE' });
                if (done) { qDetail.hidden = true; reloadAll(); }
            }
        } finally {
            button.disabled = false;
        }
    });

    // ---------------------------------------------------------------
    // Nạp lần đầu
    // ---------------------------------------------------------------
    async function reloadAll() {
        await loadSummary();
        // Ngưỡng dùng để tô đậm dòng "nóng" trong bảng câu hỏi - đọc lại sau mỗi
        // lần nạp số liệu để nó không lạc hậu khi admin vừa đổi cấu hình.
        currentThreshold = Number(thresholdInput.value) || 10;
        loadFaqs();
        if (!panels.questions.hidden) loadQuestions();
    }

    (async function init() {
        await loadSettings();
        currentThreshold = Number(thresholdInput.value) || 10;
        await loadSummary();
        loadFaqs();
    })();
})();
