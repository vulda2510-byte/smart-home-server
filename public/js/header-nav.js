// public/js/header-nav.js
// Sprint G Phần 1: đánh dấu mục điều hướng đang xem trên thanh header.
//
// CSS đã có sẵn quy tắc cho `.nav a.active` từ trước nhưng chưa có gì gắn
// class đó vào - nên trước đây không trang nào sáng mục tương ứng. Làm ở
// phía client để KHÔNG phải đụng vào controller/route (server hiện không
// đẩy đường dẫn hiện tại xuống view).
//
// Thuần hiển thị: không gọi API, không đổi href, không chặn điều hướng.

document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('.header .nav');
    if (!nav) return;

    const path = window.location.pathname;

    // Chọn liên kết khớp SÂU nhất: "/recipes/detail/9" phải sáng mục
    // "/recipes" chứ không phải mục "/" (mọi đường dẫn đều bắt đầu bằng "/").
    let best = null;
    let bestLength = -1;

    nav.querySelectorAll('a[href]').forEach(link => {
        const href = link.getAttribute('href');
        if (!href || !href.startsWith('/')) return;

        const isMatch = href === '/'
            ? path === '/'
            : (path === href || path.startsWith(href + '/'));

        if (isMatch && href.length > bestLength) {
            best = link;
            bestLength = href.length;
        }
    });

    if (best) {
        best.classList.add('active');
        // aria-current cho trình đọc màn hình - chỉ nhìn thấy màu vàng thì
        // người dùng bàn phím/đọc màn hình không biết đang ở đâu.
        best.setAttribute('aria-current', 'page');
    }
});
