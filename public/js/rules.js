// public/js/rules.js
// Trang quy định công khai (/rules/:slug).
//
// Script này chỉ THÊM tiện nghi. Mọi thứ thiết yếu đã hoạt động khi không có
// JavaScript: accordion là <details> của trình duyệt, còn tìm kiếm và lọc là một
// form GET do server xử lý. Ở đây chỉ có ba việc nhỏ mà HTML thuần không làm
// được.

(function () {
    'use strict';

    const sections = document.getElementById('rulesSections');
    if (!sections) return;

    const items = Array.from(sections.querySelectorAll('details.rules-section'));
    const expandBtn = document.getElementById('rulesExpandAll');

    // ---------------------------------------------------------------
    // 1. Mở / đóng tất cả
    // ---------------------------------------------------------------
    // Nhãn nút phản ánh việc nó SẼ làm, và được tính lại từ trạng thái thật của
    // các mục - nếu chỉ lật một biến cờ, nút sẽ nói sai ngay khi người dùng tự
    // mở một mục bằng tay.
    function syncExpandLabel() {
        if (!expandBtn) return;
        const allOpen = items.length > 0 && items.every(d => d.open);
        expandBtn.textContent = allOpen ? 'Collapse all' : 'Expand all';
        expandBtn.dataset.action = allOpen ? 'collapse' : 'expand';
    }

    if (expandBtn) {
        expandBtn.addEventListener('click', () => {
            const shouldOpen = expandBtn.dataset.action !== 'collapse';
            items.forEach(d => { d.open = shouldOpen; });
            syncExpandLabel();
        });
    }

    items.forEach(d => d.addEventListener('toggle', syncExpandLabel));
    syncExpandLabel();

    // ---------------------------------------------------------------
    // 2. Mục lục: mở đúng mục được trỏ tới
    // ---------------------------------------------------------------
    // Một <details> đang đóng thì phần thân của nó không có trong luồng hiển
    // thị, nên nhảy tới #anchor sẽ dừng ở tiêu đề mà không cho thấy nội dung.
    // Mở nó ra trước rồi mới cuộn.
    function revealTarget(hash) {
        if (!hash) return;
        let target;
        try {
            target = sections.querySelector(hash);
        } catch (_) {
            return; // hash không phải bộ chọn hợp lệ
        }
        if (!target) return;

        target.open = true;
        syncExpandLabel();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    document.querySelectorAll('.rules-toc-link').forEach(link => {
        link.addEventListener('click', (event) => {
            const hash = link.getAttribute('href');
            if (!hash || hash.charAt(0) !== '#') return;
            event.preventDefault();
            revealTarget(hash);
            // Cập nhật thanh địa chỉ để người đọc sao chép được liên kết sâu.
            if (window.history && window.history.replaceState) {
                window.history.replaceState(null, '', hash);
            }
        });
    });

    // Vào trang bằng một liên kết sâu có sẵn (#rule-xxxx).
    if (window.location.hash) revealTarget(window.location.hash);

    // ---------------------------------------------------------------
    // 3. Đánh dấu mục đang đọc trên mục lục
    // ---------------------------------------------------------------
    // Dùng IntersectionObserver thay vì bắt sự kiện scroll: trình duyệt tự gộp
    // nhịp, nên không có hàm nào chạy hàng chục lần mỗi giây khi cuộn.
    if ('IntersectionObserver' in window) {
        const links = new Map();
        document.querySelectorAll('.rules-toc-link').forEach(link => {
            links.set(link.getAttribute('href').slice(1), link);
        });

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                const link = links.get(entry.target.id);
                if (link) link.classList.toggle('is-current', entry.isIntersecting);
            });
        }, {
            // Vùng nhận diện nằm ở phần trên màn hình: mục "đang đọc" là mục vừa
            // đi qua đỉnh khung nhìn, không phải mục nằm giữa.
            rootMargin: '-80px 0px -70% 0px'
        });

        items.forEach(d => observer.observe(d));
    }
})();
