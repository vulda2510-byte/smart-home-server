// src/controllers/admin.controller.js
'use strict';

const profileService = require('../services/profile.service');
const recipeService = require('../services/recipe.service');
const tipService = require('../services/tip.service');
const contestService = require('../services/contest.service');
const submissionService = require('../services/contestSubmission.service');
const navigationService = require('../services/navigation.service');

/**
 * Khu Quản trị.
 *
 * Toàn bộ trang admin dùng CHUNG layout Profile (dashboard-wrapper +
 * member-sidebar) nên controller này phải nạp đúng bộ dữ liệu mà layout đó cần:
 * user, stats, membership. Dữ liệu lấy từ profileService - KHÔNG truy vấn lại
 * và không viết lại logic đã có.
 *
 * Quyền admin do middleware authorize('admin') ở tầng route đảm nhiệm.
 */

// Nạp dữ liệu khung layout dùng chung cho mọi trang admin.
async function loadShell(req, res) {
    const data = await profileService.getDashboardData(res.locals.user.id);
    if (!data) {
        res.redirect('/logout');
        return null;
    }
    // Menu sidebar do navigation.service dựng; view chỉ việc vẽ.
    return { ...data, sidebarNav: navigationService.buildSidebar(data.user) };
}

/**
 * Các mục chưa triển khai trong sprint này.
 * Khai báo một chỗ để điều hướng luôn hoạt động (không có link chết) và khi
 * làm thật chỉ cần thay bằng route riêng.
 */
const PLACEHOLDERS = {
    users: {
        tab: 'admin-users',
        title: 'User Management',
        subtitle: 'Accounts, roles and membership status.',
        summary: 'Browse every registered account, adjust roles and review membership status.'
    },
    // 'contests' đã có trang thật (getContests bên dưới) nên không còn giữ chỗ.
    // 'announcements' đã có trang thật (announcement.controller.renderAdminPage,
    // Sprint 6) nên cũng đã rời khỏi danh sách này.
    // 'feedback' đã có trang thật (feedback.controller.renderAdminPage,
    // Sprint 7 Phần 2) nên đã rời khỏi danh sách giữ chỗ này.
    // 'faq' đã có trang thật (faq.controller.renderAdminPage, Sprint 8 Phần 2)
    // nên đã rời khỏi danh sách giữ chỗ này.
    // 'membership-plans' đã có trang thật (membershipPlan.controller.renderAdminPage,
    // Sprint 10 Part 3) nên đã rời khỏi danh sách giữ chỗ này.

    // 'website-settings' đã có trang thật (setting.controller.renderControlCenter,
    // Sprint 9 Part 1) nên đã rời khỏi danh sách giữ chỗ này.
};

module.exports = {
    // GET /admin/dashboard - tổng quan, dùng lại layout Profile.
    async getDashboard(req, res, next) {
        try {
            const shell = await loadShell(req, res);
            if (!shell) return;

            res.render('admin/dashboard', {
                ...shell,
                title: 'Admin Dashboard - James Thew',
                activeTab: 'admin-dashboard'
            });
        } catch (error) {
            console.error('admin.controller.getDashboard error:', error);
            next(error);
        }
    },

    /**
     * GET /admin/recipes - Quản lý công thức.
     * Danh mục / độ khó / cấp gói đều lấy từ recipeService (nguồn dữ liệu chung
     * với trang công khai), nên không có bảng dữ liệu nào bị nhân bản ở đây.
     */
    async getRecipes(req, res, next) {
        try {
            const [shell, categories, tierOptions] = await Promise.all([
                loadShell(req, res),
                recipeService.getCategories(),
                recipeService.getTierOptions()
            ]);
            if (!shell) return;

            res.render('admin/recipes', {
                ...shell,
                title: 'Recipe Management - James Thew',
                activeTab: 'admin-recipes',
                categories,
                tierOptions,
                difficultyOptions: recipeService.difficultyOptions,
                statusOptions: recipeService.statusOptions
            });
        } catch (error) {
            console.error('admin.controller.getRecipes error:', error);
            next(error);
        }
    },

    /**
     * GET /admin/tips - Quản lý mẹo nấu ăn.
     * Danh mục và danh sách trạng thái lấy từ tipService (cùng nguồn dữ liệu
     * với section Tips công khai), nên không có bảng dữ liệu nào bị nhân bản.
     */
    async getTips(req, res, next) {
        try {
            const [shell, categories] = await Promise.all([
                loadShell(req, res),
                tipService.getCategories()
            ]);
            if (!shell) return;

            res.render('admin/tips', {
                ...shell,
                title: 'Tip Management - James Thew',
                activeTab: 'admin-tips',
                categories,
                statusOptions: tipService.statusOptions
            });
        } catch (error) {
            console.error('admin.controller.getTips error:', error);
            next(error);
        }
    },

    /**
     * GET /admin/contests - Quản lý cuộc thi.
     * Danh mục và các danh sách lựa chọn lấy từ contestService (cùng nguồn với
     * trang công khai) nên không có bảng dữ liệu nào bị nhân bản ở đây.
     */
    async getContests(req, res, next) {
        try {
            const [shell, categories] = await Promise.all([
                loadShell(req, res),
                contestService.getCategories()
            ]);
            if (!shell) return;

            res.render('admin/contests', {
                ...shell,
                title: 'Contest Management - James Thew',
                activeTab: 'admin-contests',
                categories,
                statusOptions: contestService.statusOptions,
                publishStatusOptions: contestService.publishStatusOptions,
                typeOptions: contestService.typeOptions,
                scaleOptions: contestService.scaleOptions,
                sortOptions: contestService.sortOptions,
                bulkActions: contestService.bulkActions
            });
        } catch (error) {
            console.error('admin.controller.getContests error:', error);
            next(error);
        }
    },

    /**
     * GET /admin/contests/:id - Chi tiết một cuộc thi phía quản trị.
     * Số liệu do contestService (dùng lại buildEntryStats của Sprint 3) và danh
     * sách bài dự thi do contestSubmissionService cung cấp; controller chỉ GHÉP
     * hai kết quả lại - không có truy vấn nào viết ở tầng này.
     */
    async getContestDetail(req, res, next) {
        try {
            const shell = await loadShell(req, res);
            if (!shell) return;

            const detail = await contestService.getAdminContestDetail(
                req.params.id, req.contestAccess
            );
            const [entries, winners] = await Promise.all([
                submissionService.findAllForAdmin(
                    { contest_id: detail.contest.id, limit: 50 }, req.contestAccess
                ),
                // Danh sách trao giải cho bảng chấm giải (Sprint 5).
                contestService.getWinnersForContest(detail.contest.id, req.contestAccess)
            ]);

            res.render('admin/contest-detail', {
                ...shell,
                title: `${detail.contest.title} - Contest Management`,
                activeTab: 'admin-contests',
                contest: detail.contest,
                owner: detail.owner,
                stats: detail.stats,
                entries: entries.rows,
                entryTotal: entries.count,
                winners: winners.winners,
                winnerCount: winners.winnerCount,
                winnerStatus: winners.winnerStatus,
                winnerRanks: contestService.winnerRanks,
                // Chỉ bài ĐÃ DUYỆT mới được chọn trao giải - cùng quy tắc mà
                // contestService.assertSubmissionAwardable đang chặn ở server.
                approvedEntries: entries.rows.filter(e => e.status === 'approved')
            });
        } catch (error) {
            if (error.status === 404) {
                return res.status(404).render('error', {
                    title: 'Contest Not Found - James Thew',
                    message: 'Cuộc thi bạn muốn xem không tồn tại.'
                });
            }
            console.error('admin.controller.getContestDetail error:', error);
            next(error);
        }
    },

    /**
     * GET /admin/contest-entries - Quản lý bài dự thi.
     * Danh sách trạng thái lấy từ contestSubmissionService (cùng nguồn với API
     * công khai) nên không có bảng dữ liệu nào bị nhân bản ở đây.
     */
    async getContestEntries(req, res, next) {
        try {
            const shell = await loadShell(req, res);
            if (!shell) return;

            res.render('admin/contest-entries', {
                ...shell,
                title: 'Contest Entries - James Thew',
                activeTab: 'admin-posts',
                statusOptions: submissionService.statusOptions
            });
        } catch (error) {
            console.error('admin.controller.getContestEntries error:', error);
            next(error);
        }
    },

    // Các mục còn lại: render đúng layout với thông báo "sắp có",
    // để điều hướng đầy đủ mà không có trang lỗi.
    async getPlaceholder(req, res, next) {
        try {
            const section = PLACEHOLDERS[req.params.section];
            if (!section) return next(); // rơi xuống 404 chuẩn của app

            const shell = await loadShell(req, res);
            if (!shell) return;

            res.render('admin/placeholder', {
                ...shell,
                title: `${section.title} - James Thew`,
                activeTab: section.tab,
                section
            });
        } catch (error) {
            console.error('admin.controller.getPlaceholder error:', error);
            next(error);
        }
    },

    // Xuất ra để route dựng danh sách đường dẫn hợp lệ.
    PLACEHOLDER_SECTIONS: Object.keys(PLACEHOLDERS)
};
