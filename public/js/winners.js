// public/js/winners.js
// Trang công khai /contests/winners - Hall of Fame.
//
// Nguồn dữ liệu là /api/v1/hall-of-fame (Sprint 5 Extension). Service ép cứng
// status = active + is_public = true, nên bản ẩn và bản đã thu hồi KHÔNG BAO
// GIỜ tới được đây - client không cần (và không thể) tự lọc lại.
//
// Thứ tự cũng do server quyết định (nổi bật trước, rồi display_order, rồi
// hạng): sắp lại ở client sẽ tạo ra thứ tự thứ hai lệch với trang quản trị.
//
// Trước đây tệp này ghép thẳng dữ liệu người dùng vào innerHTML; nay dùng
// escapeHtml của dom-utils.js (đã nạp sẵn trong header) cho mọi trường.

document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById('winnerFilterForm');
    const tbody = document.getElementById('winnersTableBody');
    if (!tbody) return;

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const COLSPAN = 5;

    // Nhãn hạng do server trả về (rankLabel) - không dịch lại ở client để
    // Contest Detail, Contest Center và trang này luôn gọi giống nhau.
    function rankBadge(w) {
        return `<span class="contest-badge contest-badge-rank-${Number(w.rank)}">${esc(w.rankLabel)}</span>`;
    }

    function winnerCell(w) {
        const name = w.user ? (w.user.displayName || w.user.username) : 'Thành viên';
        const avatar = w.user && w.user.avatarUrl
            ? `<img src="${esc(w.user.avatarUrl)}" alt="" class="contest-winner-avatar"
                    data-fallback-icon="🏆" data-fallback-class="contest-winner-avatar contest-winner-avatar-fallback">`
            : `<span class="contest-winner-avatar contest-winner-avatar-fallback">${esc(name.charAt(0).toUpperCase())}</span>`;

        return `
            <div class="hof-winner-cell">
                ${avatar}
                <span>
                    <strong>${esc(name)}</strong>
                    ${w.user ? `<br><span class="text-muted">@${esc(w.user.username)}</span>` : ''}
                </span>
            </div>`;
    }

    function contestCell(w) {
        if (!w.contest) return '<em class="text-muted">N/A</em>';
        const title = `<a href="/contests/detail/${encodeURIComponent(w.contest.id)}" class="text-link">${esc(w.contest.title)}</a>`;
        // Câu chuyện / điểm nhấn do admin soạn trong Hall of Fame.
        const story = w.story ? `<br><span class="text-muted hof-story">${esc(w.story)}</span>` : '';
        return title + story;
    }

    async function loadWinners() {
        const params = new URLSearchParams(new FormData(form)).toString();

        try {
            tbody.innerHTML = `<tr><td colspan="${COLSPAN}" class="text-center py-4">Đang tải dữ liệu...</td></tr>`;
            const res = await fetch(`/api/v1/hall-of-fame?${params}`);
            const result = await res.json();

            if (!res.ok || !result.success || !result.rows || result.rows.length === 0) {
                tbody.innerHTML = `<tr><td colspan="${COLSPAN}" class="text-center text-muted py-5">Không tìm thấy dữ liệu.</td></tr>`;
                return;
            }

            tbody.innerHTML = result.rows.map(w => `
                <tr class="${w.isFeatured ? 'hof-featured-row' : ''}">
                    <td class="py-3 text-center">
                        ${rankBadge(w)}
                        ${w.isFeatured ? '<br><span class="contest-badge contest-badge-featured">Nổi bật</span>' : ''}
                    </td>
                    <td class="text-start py-3">${winnerCell(w)}</td>
                    <td class="text-start py-3">${contestCell(w)}</td>
                    <td class="text-start py-3">
                        <strong>${esc(w.prize || 'Cúp kỷ niệm')}</strong>
                        ${w.awardDescription ? `<br><span class="text-muted">${esc(w.awardDescription)}</span>` : ''}
                    </td>
                    <td class="py-3 text-center">${esc(new Date(w.awarded_at).toLocaleDateString('vi-VN'))}</td>
                </tr>
            `).join('');
        } catch (err) {
            console.error("Error loading winners:", err);
            tbody.innerHTML = `<tr><td colspan="${COLSPAN}" class="text-center text-danger py-5">Lỗi kết nối dữ liệu.</td></tr>`;
        }
    }

    if (form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            loadWinners();
        });
        // Đổi ô lọc dạng select thì nạp lại luôn, không bắt bấm nút.
        form.querySelectorAll('select').forEach(el => el.addEventListener('change', loadWinners));
    }

    loadWinners();
});
