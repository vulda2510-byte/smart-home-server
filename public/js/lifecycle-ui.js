// public/js/lifecycle-ui.js
// Mẫu giao diện vòng đời dùng CHUNG cho toàn site (Epic 1, Sprint G Phần 1).
//
// Nạp trên MỌI trang, cùng chỗ với dom-utils.js/notify.js (xem partials/header.ejs)
// - đây là lớp tiện ích không có tác dụng phụ khi nạp, giống hai tệp kia.
//
// Đây là PHẦN CHUNG, không gắn với module nào, tách ra từ moderation-ui.js
// (Sprint C Phần 4): nhãn trạng thái, hộp thoại xác nhận, dải thông báo kết quả,
// và cách đọc lỗi backend. moderation-ui.js giờ DÙNG LẠI các hàm này thay vì tự
// định nghĩa lần hai - xem khối "const Core = window.LifecycleUI" ở đầu tệp đó.
//
// KHÔNG CÓ QUY TẮC NGHIỆP VỤ Ở ĐÂY. Tệp này không biết module nào cho khôi phục,
// module nào cấm xoá vĩnh viễn, mục nào hiện đang ở trạng thái gì - nó chỉ vẽ
// đúng những gì được truyền vào. Trang gọi nó (Recipe, Tip, Moderation...) vẫn là
// nơi quyết định hành động nào hợp lệ, dựa trên dữ liệu backend đã trả về.

(function (window) {
    'use strict';

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));

    // ==============================================================
    // 1. ĐỊNH DẠNG
    // ==============================================================

    /** 'faq_question' -> 'Faq question'. Chỉ dùng khi dữ liệu không kèm nhãn sẵn. */
    function humanise(value) {
        const raw = String(value || '').replace(/_/g, ' ').trim();
        return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : '—';
    }

    /** Mốc thời gian tuyệt đối. Không "3 phút trước" - không tự tính lại thời gian. */
    function stamp(iso) {
        if (!iso) return '';
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return '';
        return date.toLocaleString('en-GB', {
            day: 'numeric', month: 'short', year: 'numeric',
            hour: '2-digit', minute: '2-digit'
        });
    }

    function num(value) {
        const n = Number(value);
        return Number.isFinite(n) ? n.toLocaleString('en-GB') : '—';
    }

    /**
     * Nhãn trạng thái vòng đời (dùng class .mod-state sẵn có của moderation.css -
     * tệp đó được nạp toàn site qua style.css nên lớp này dùng lại được ở bất kỳ
     * trang nào, không riêng khu quản trị).
     *
     * Luôn có CHỮ, không bao giờ chỉ có màu: người không phân biệt được màu vẫn
     * phải đọc được mục này đang ở đâu.
     */
    function stateBadge(state) {
        if (!state) return '<span class="mod-state">—</span>';
        return `<span class="mod-state mod-state-${esc(state)}">${esc(humanise(state))}</span>`;
    }

    function chip(text, extraClass) {
        if (!text) return '';
        return `<span class="mod-chip${extraClass ? ' ' + extraClass : ''}">${esc(text)}</span>`;
    }

    function emptyState(icon, title, text) {
        return `<div class="empty-state">
            <span class="empty-state-icon" aria-hidden="true">${icon}</span>
            <p class="empty-state-title">${esc(title)}</p>
            <p>${esc(text)}</p>
        </div>`;
    }

    // ==============================================================
    // 2. LỖI
    //
    // Không bao giờ in vết ngăn xếp, và cũng không bao giờ nuốt lỗi. Với 409 và
    // 422, THÔNG ĐIỆP CỦA SERVER mới là phần có giá trị ("Cannot move from
    // active to purged.") nên nó được hiển thị nguyên văn.
    // ==============================================================

    const STATUS_TITLE = {
        400: 'That request was not valid',
        401: 'Session expired',
        403: 'Not allowed',
        404: 'No longer available',
        409: 'Action refused',
        422: 'That request was not valid',
        500: 'Something went wrong on the server'
    };

    const STATUS_FALLBACK = {
        400: 'Check the details and try again.',
        401: 'Please sign in again.',
        403: 'Your account is not permitted to do this.',
        404: 'This item no longer exists. Refresh the page to see the current state.',
        409: 'The item is not in a state that allows this action.',
        422: 'The server rejected the values sent.',
        500: 'Please try again in a moment.'
    };

    function describeError(status, body) {
        if (!status) {
            return { title: 'Could not reach the server', text: 'Check your connection and try again.', retryable: true };
        }
        const key = STATUS_TITLE[status] ? status : (status >= 500 ? 500 : 400);
        return {
            title: STATUS_TITLE[key],
            text: (body && body.message) || STATUS_FALLBACK[key],
            retryable: status >= 500 || status === 409
        };
    }

    /** Gọi API và luôn trả về { ok, status, body } - không bao giờ ném. */
    async function request(url, options = {}) {
        try {
            const res = await fetch(url, {
                headers: { Accept: 'application/json', ...(options.headers || {}) },
                ...options
            });
            // 204 không có thân phản hồi - json() sẽ ném nếu gọi thẳng.
            const body = res.status === 204 ? null : await res.json().catch(() => null);
            return { ok: res.ok && (!body || body.success !== false), status: res.status, body };
        } catch (error) {
            return { ok: false, status: 0, body: null };
        }
    }

    // ==============================================================
    // 3. HỘP THOẠI XÁC NHẬN
    //
    // Dùng đúng khuôn .modal-overlay/.modal-box sẵn có (membership-admin.css),
    // cùng khuôn mọi hộp thoại xác nhận trong khu quản trị đã dùng.
    //
    // `lead`/`detail` do TRANG GỌI truyền vào - tệp này không tự đoán module nào
    // xoá mềm hay xoá vĩnh viễn. Trang gọi phải nói đúng sự thật backend làm gì
    // (ví dụ: "sẽ được chuyển vào Trash, có thể khôi phục" chứ không phải
    // "không thể hoàn tác" nếu thực ra backend chỉ xoá mềm).
    // ==============================================================

    function confirmAction({ title, lead, detail, confirmLabel, danger = false }) {
        return new Promise(resolve => {
            const opener = document.activeElement;

            const overlay = document.createElement('div');
            overlay.className = 'modal-overlay';
            overlay.innerHTML = `
                <div class="modal-box" role="alertdialog" aria-modal="true"
                     aria-labelledby="lcConfirmTitle" aria-describedby="lcConfirmBody">
                    <h3 class="card-title" id="lcConfirmTitle">${esc(title)}</h3>
                    <div id="lcConfirmBody">
                        <p class="mod-confirm-lead${danger ? ' is-danger' : ''}">${esc(lead)}</p>
                        ${detail ? `<p class="mod-confirm-detail">${esc(detail)}</p>` : ''}
                    </div>
                    <div class="flex-between mod-confirm-actions">
                        <button type="button" class="btn-gold-outline" data-lc-cancel>Cancel</button>
                        <button type="button" class="${danger ? 'mod-btn-danger' : 'btn-gold-solid'}"
                                data-lc-confirm>${esc(confirmLabel || 'Confirm')}</button>
                    </div>
                </div>`;
            document.body.appendChild(overlay);

            const box = overlay.querySelector('.modal-box');
            const cancelBtn = overlay.querySelector('[data-lc-cancel]');
            const confirmBtn = overlay.querySelector('[data-lc-confirm]');

            function close(result) {
                document.removeEventListener('keydown', onKey, true);
                overlay.remove();
                if (opener && typeof opener.focus === 'function') opener.focus();
                resolve(result);
            }

            function onKey(event) {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    close(false);
                    return;
                }
                if (event.key !== 'Tab') return;
                // Giữ tiêu điểm trong hộp: Tab ở nút cuối quay về nút đầu và ngược lại.
                const focusable = box.querySelectorAll('button');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault(); last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault(); first.focus();
                }
            }

            cancelBtn.addEventListener('click', () => close(false));
            confirmBtn.addEventListener('click', () => close(true));
            overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(false); });
            document.addEventListener('keydown', onKey, true);

            // Hành động phá huỷ mở với tiêu điểm ở Cancel, không ở nút xác nhận:
            // một phím Enter theo quán tính không được phép xoá thứ gì.
            (danger ? cancelBtn : confirmBtn).focus();
        });
    }

    // ==============================================================
    // 4. THÔNG BÁO KẾT QUẢ
    // ==============================================================

    /**
     * Dải thông báo dùng chung. role="status" + aria-live để trình đọc màn hình
     * đọc được kết quả của một thao tác vừa chạy xong.
     */
    function notice(target, kind, text) {
        const el = typeof target === 'string' ? document.getElementById(target) : target;
        if (!el) return;
        if (!text) {
            el.innerHTML = '';
            el.className = 'mod-notice';
            return;
        }
        el.className = `mod-notice is-${kind}`;
        el.innerHTML = `<span class="mod-notice-icon" aria-hidden="true">${
            kind === 'error' ? '⚠' : '✓'}</span><span>${esc(text)}</span>`;
    }

    window.LifecycleUI = {
        esc, humanise, stamp, num,
        stateBadge, chip, emptyState,
        describeError, request,
        confirmAction, notice
    };
})(window);
