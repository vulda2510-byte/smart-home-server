// src/services/navigation.service.js
'use strict';

/**
 * Cấu hình điều hướng cho sidebar dùng chung (Profile + Administration).
 *
 * Trước đây danh sách này nằm ngay trong member-sidebar.ejs, tức là dữ liệu
 * điều hướng bị trộn vào tầng hiển thị. Tách ra đây để:
 *   - view chỉ còn việc vẽ (thuần presentation),
 *   - module mới (Tips, Contests, Feedback...) chỉ cần THÊM MỘT DÒNG cấu hình
 *     chứ không phải sửa markup.
 *
 * `icon` là thuộc tính `d` của thẻ <path> trong SVG - giữ nguyên bộ icon đang
 * dùng để giao diện không đổi.
 */

// Menu cho mọi thành viên đã đăng nhập.
const PROFILE_NAV = Object.freeze([
    {
        tab: 'dashboard',
        href: '/profile/dashboard',
        label: 'Dashboard',
        icon: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z'
    },
    {
        tab: 'recipes',
        href: '/profile/recipes',
        label: 'Recipes',
        icon: 'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5'
    },
    {
        tab: 'tips',
        href: '/profile/tips',
        label: 'Tips',
        icon: 'M9 18h6M10 22h4M12 2a7 7 0 00-4 12.7V17h8v-2.3A7 7 0 0012 2z'
    },
    /**
     * Contest Center (Sprint 3).
     *
     * Trước đây Profile chỉ có "Contest Entries", nên người TỔ CHỨC cuộc thi
     * không có chỗ nào quản lý cuộc thi của mình. Mục này gom cả hai vai trò -
     * người tổ chức và người dự thi - vào một nhóm.
     *
     * `children` là cấu trúc lồng DUY NHẤT trong sidebar; member-sidebar.ejs
     * vẫn là layout cũ, chỉ vẽ thêm một danh sách con khi có `children`.
     */
    {
        tab: 'contest-center',
        href: '/profile/contest-center',
        label: 'Contest Center',
        icon: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0zM7 6H4v2a3 3 0 003 3M17 6h3v2a3 3 0 01-3 3',
        children: [
            { tab: 'contest-center', href: '/profile/contest-center', label: 'Overview' },
            { tab: 'contest-mine', href: '/profile/contests', label: 'My Contests' },
            { tab: 'contest-entries', href: '/profile/contest-entries', label: 'My Entries' }
        ]
    },
    /**
     * Announcement (Sprint 6) - hộp thông báo + những gì người dùng đã gửi.
     * Đặt ngay sau Contest Center và TRƯỚC Settings, đúng thứ tự đề bài.
     */
    {
        tab: 'announcements',
        href: '/profile/announcements',
        label: 'Announcement',
        icon: 'M3 11l18-6v14l-18-6zM7 12v5a2 2 0 004 0'
    },
    /**
     * Feedback (Sprint 7, Phần 2) - góp ý người dùng đã gửi qua Support Center.
     * Đặt sau Announcement và TRƯỚC Subscription, cùng nhóm "những gì tôi đã
     * gửi đi" với mục Announcement ngay trên nó.
     */
    {
        tab: 'feedback',
        href: '/profile/feedback',
        label: 'Feedback',
        icon: 'M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z'
    },
    /**
     * Contact (Sprint 7, Phần 3) - yêu cầu hỗ trợ đã gửi và trạng thái trả lời.
     * Đứng ngay dưới Feedback: cùng nhóm "những gì tôi đã gửi đi", nhưng là mục
     * riêng vì đây mới là nơi người dùng CHỜ hồi âm.
     */
    {
        tab: 'contact',
        href: '/profile/contact',
        label: 'Contact Requests',
        icon: 'M4 4h16v12H4zM4 4l8 6 8-6'
    },
    /**
     * My Questions (Sprint 8, Phần 2) - câu hỏi đã gửi vào Question Queue và
     * trạng thái của chúng. Cùng nhóm "những gì tôi đã gửi đi" với hai mục trên.
     */
    {
        tab: 'questions',
        href: '/profile/questions',
        label: 'My Questions',
        icon: 'M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3M12 17h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z'
    },
    {
        tab: 'subscription',
        href: '/profile/subscription',
        label: 'Subscription',
        icon: 'M1 4h22v16H1zM1 10h22'
    },
    {
        tab: 'settings',
        href: '/profile/settings',
        label: 'Settings',
        icon: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z'
    }
]);

/**
 * Menu quản trị. Hiện tại chỉ Recipe Management hoạt động đầy đủ; các mục còn
 * lại là trang giữ chỗ (xem admin.controller). Khi làm thật chỉ cần đổi route,
 * không phải đụng vào sidebar.
 */
const ADMIN_NAV = Object.freeze([
    { tab: 'admin-dashboard', href: '/admin/dashboard', label: 'Dashboard', icon: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z' },
    { tab: 'admin-recipes', href: '/admin/recipes', label: 'Recipe Management', icon: 'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5' },
    { tab: 'admin-users', href: '/admin/users', label: 'User Management', icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M15 7a3 3 0 11-6 0 3 3 0 016 0z' },
    { tab: 'admin-tips', href: '/admin/tips', label: 'Tip Management', icon: 'M9 18h6M10 22h4M12 2a7 7 0 00-4 12.7V17h8v-2.3A7 7 0 0012 2z' },
    { tab: 'admin-contests', href: '/admin/contests', label: 'Contest Management', icon: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0zM7 6H4v2a3 3 0 003 3M17 6h3v2a3 3 0 01-3 3' },
    { tab: 'admin-posts', href: '/admin/contest-entries', label: 'Contest Entries', icon: 'M4 4h16v12H7l-3 3zM8 9h8M8 12h5' },
    // Hall of Fame (Sprint 5 Extension) - quản lý TRƯNG BÀY người thắng.
    // Đứng cạnh Contest Management chứ không thay thế: chọn người thắng vẫn ở
    // Contest Detail > Winner Panel.
    { tab: 'admin-hall-of-fame', href: '/admin/hall-of-fame', label: 'Hall of Fame', icon: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0zM7 6H4v2a3 3 0 003 3M17 6h3v2a3 3 0 01-3 3' },
    { tab: 'admin-announcements', href: '/admin/announcements', label: 'Announcements', icon: 'M3 11l18-6v14l-18-6zM7 12v5a2 2 0 004 0' },
    // Support Center (Sprint 7, Phần 4) - tầng nhìn TỔNG, đứng ngay trước hai
    // hộp thư mà nó tổng hợp.
    { tab: 'admin-support-center', href: '/admin/support-center', label: 'Support Center', icon: 'M12 2a10 10 0 100 20 10 10 0 000-20zM9.09 9a3 3 0 015.83 1c0 2-3 3-3 3M12 17h.01' },
    { tab: 'admin-feedback', href: '/admin/feedback', label: 'Feedback', icon: 'M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z' },
    // Contact (Sprint 7, Phần 3) - hộp thư CHỜ HỒI ÂM, tách khỏi Feedback.
    { tab: 'admin-contact', href: '/admin/contact', label: 'Contact Requests', icon: 'M4 4h16v12H4zM4 4l8 6 8-6' },
    // Rule Management (Sprint 8, Phần 1) - MỘT trang cho cả ba nhóm quy định.
    { tab: 'admin-rules', href: '/admin/rules', label: 'Rule Management', icon: 'M3 6h18M3 12h18M3 18h12M17 16l2 2 4-4' },
    { tab: 'admin-faq', href: '/admin/faq', label: 'FAQ', icon: 'M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3M12 17h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z' },
    // Moderation Dashboard (Epic 1, Sprint C Phần 3) - tầng nhìn TỔNG của vòng
    // đời trên cả 11 module. Không thay trang nào: việc xử lý từng mục vẫn diễn
    // ra ở đúng trang quản trị của module đó.
    // Ba mục con (Sprint C Phần 4): Dashboard là tầng nhìn tổng, Queues là mọi
    // hàng đợi backend công bố, Trash là Trash Center hợp nhất. KHÔNG thêm mục
    // cho tính năng chưa có màn hình (Bulk, Automation, Audit Log...).
    {
        tab: 'admin-moderation', href: '/admin/moderation', label: 'Moderation',
        icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
        children: [
            { tab: 'admin-moderation', href: '/admin/moderation', label: 'Dashboard' },
            { tab: 'admin-moderation-queues', href: '/admin/moderation/queues', label: 'Queues' },
            { tab: 'admin-moderation-trash', href: '/admin/moderation/trash', label: 'Trash Center' }
        ]
    },
    // Membership Admin Center (Sprint 10 Part 1) - Dashboard + Subscription
    // Management. Khác '/admin/membership-plans' bên dưới (giá/tính năng gói,
    // vẫn là trang giữ chỗ, chưa xây).
    { tab: 'admin-membership', href: '/admin/membership', label: 'Membership', icon: 'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75' },
    { tab: 'admin-plans', href: '/admin/membership-plans', label: 'Membership Plans', icon: 'M1 4h22v16H1zM1 10h22' },
    { tab: 'admin-settings', href: '/admin/website-settings', label: 'Website Settings', icon: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6' }
]);

class NavigationService {
    /**
     * Dựng cấu hình sidebar cho một người dùng.
     * Nhóm Administration CHỈ xuất hiện với role 'admin' - view không tự quyết
     * định quyền, nó chỉ vẽ đúng những gì được đưa xuống.
     */
    buildSidebar(user) {
        const isAdmin = !!user && String(user.role || '').toLowerCase() === 'admin';
        return {
            profile: PROFILE_NAV,
            admin: isAdmin ? ADMIN_NAV : []
        };
    }

    // Danh sách mục quản trị (admin.controller dùng để sinh route giữ chỗ).
    get adminNav() {
        return ADMIN_NAV;
    }
}

module.exports = new NavigationService();
