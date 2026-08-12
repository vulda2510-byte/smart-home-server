// public/js/dom-utils.js
// Tiện ích DOM dùng chung cho toàn bộ script phía client.
// Nạp trong partials/header.ejs (giống notify.js) nên mọi trang đều có sẵn.
//
// Trước đây hàm escapeHtml được chép lại y hệt trong admin-recipes.js,
// admin-dashboard.js, profile.js và recipe-form.js (dưới tên escapeAttr),
// trong khi recipes.js / recipe-detail.js lại KHÔNG có bản nào - dẫn tới dữ liệu
// người dùng nhập bị ghép thẳng vào innerHTML.

(function (window) {
    'use strict';

    const HTML_ESCAPES = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    };

    /**
     * Chuyển giá trị bất kỳ thành chuỗi an toàn để ghép vào HTML.
     * Dùng cho MỌI dữ liệu do người dùng nhập (tiêu đề, mô tả, tên tác giả,
     * tên nguyên liệu...) trước khi đưa vào innerHTML hoặc thuộc tính.
     */
    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch => HTML_ESCAPES[ch]);
    }

    window.escapeHtml = escapeHtml;

    /**
     * ẢNH HỎNG -> Ô GIỮ CHỖ (một bản triển khai cho toàn site).
     *
     * Ảnh có thể hỏng vì nhiều lý do ngoài tầm kiểm soát của trang: tệp đã bị
     * xoá khỏi đĩa, người dùng dán một URL ngoài không còn tồn tại, hoặc dữ
     * liệu cũ trỏ vào đường dẫn sai. Khi đó trình duyệt vẽ biểu tượng "ảnh vỡ"
     * và ghi lỗi ra console.
     *
     * Bắt sự kiện 'error' ở pha CAPTURE trên document nên áp dụng cho MỌI thẻ
     * <img> - kể cả ảnh do JS chèn sau (thẻ Tip, bảng quản trị). Nhờ vậy không
     * cần lặp lại onerror="..." ở từng view.
     *
     * Cách dùng:  <img src="…" data-fallback-icon="💡" data-fallback-class="…">
     * Ảnh KHÔNG có data-fallback-icon sẽ được bỏ qua (giữ nguyên hành vi cũ).
     */
    function replaceWithFallback(img) {
        if (!img || img.dataset.fallbackApplied === 'true') return;
        img.dataset.fallbackApplied = 'true';

        const span = document.createElement('span');
        span.className = img.dataset.fallbackClass || 'media-fallback';
        // textContent (không phải innerHTML) nên nội dung giữ chỗ không bao giờ
        // trở thành một đường chèn HTML mới.
        span.textContent = img.dataset.fallbackIcon || '🖼️';
        span.setAttribute('aria-label', img.alt || 'Image unavailable');
        img.replaceWith(span);
    }

    document.addEventListener('error', (event) => {
        const target = event.target;
        if (target && target.tagName === 'IMG' && target.dataset.fallbackIcon !== undefined) {
            replaceWithFallback(target);
        }
    }, true); // capture: sự kiện 'error' của <img> không nổi bọt

    window.applyImageFallback = replaceWithFallback;

    /**
     * Ngày hiển thị ngắn gọn: "5 Aug 2026". Trả về chuỗi rỗng nếu giá trị không
     * dùng được, để View không bao giờ in ra "Invalid Date".
     */
    function formatShortDate(value) {
        if (!value) return '';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '';
        return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }

    window.formatShortDate = formatShortDate;
})(window);
