// src/controllers/membershipAnalytics.controller.js
//
// Membership Analytics & Reporting (Sprint 10 Part 2).
//
// Controller CHỈ chuyển tiếp: nhận query, gọi service, trả JSON (hoặc mở dòng
// chảy file). KHÔNG có phép tính chỉ số nào ở đây - MRR/ARR/ARPU/Churn/
// Renewal Rate/Revenue Growth và dataset biểu đồ đều do
// MembershipAnalyticsService sở hữu.
//
// Tách hẳn khỏi membership.controller.js: API vận hành (CRUD) và API thống kê
// không dùng chung endpoint nào.

const membershipAnalyticsService = require('../services/membershipAnalytics.service');
const membershipExportService = require('../services/membershipExport.service');
const membershipService = require('../services/membership.service');
const profileService = require('../services/profile.service');
const navigationService = require('../services/navigation.service');

function sendError(res, error, fallback = 'Something went wrong.') {
    const status = error && error.status ? error.status : 500;
    if (status === 500) console.error('membershipAnalytics.controller error:', error);
    return res.status(status).json({ success: false, message: error.message || fallback });
}

module.exports = {
    // --- A. TRANG WEB ---

    /**
     * GET /admin/membership/analytics
     *
     * Part 2.1 gộp thống kê VÀO CHÍNH Membership Dashboard (một Time Filter,
     * một lần gọi API, một màn hình). Đường dẫn cũ được giữ lại và chuyển
     * hướng để liên kết/bookmark đã lưu không rơi vào 404.
     */
    renderAnalytics(req, res) {
        return res.redirect(301, '/admin/membership');
    },

    // --- B. API THỐNG KÊ (chỉ đọc) ---

    /** GET /api/v1/membership/analytics/metrics */
    async getMetrics(req, res) {
        try {
            const result = await membershipAnalyticsService.getMetricsPayload(
                req.query, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** GET /api/v1/membership/analytics/charts */
    async getCharts(req, res) {
        try {
            const result = await membershipAnalyticsService.getChartsPayload(
                req.query, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /**
     * GET /api/v1/membership/analytics/dashboard
     *
     * MỘT request duy nhất nuôi TOÀN BỘ Dashboard: KPI vận hành, chỉ số SaaS,
     * 4 biểu đồ, Insights và Recent Activities. Đổi Time Filter chỉ gọi đúng
     * endpoint này một lần.
     */
    async getDashboard(req, res) {
        try {
            const result = await membershipAnalyticsService.getDashboardPayload(
                req.query, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    /** GET /api/v1/membership/analytics/overview - chỉ số + biểu đồ, cùng một kỳ. */
    async getOverview(req, res) {
        try {
            const result = await membershipAnalyticsService.getOverviewPayload(
                req.query, req.membershipAdminAccess
            );
            return res.status(200).json({ success: true, data: result });
        } catch (error) {
            return sendError(res, error);
        }
    },

    // --- C. EXPORT (dòng chảy) ---

    /**
     * GET /api/v1/membership/analytics/export?format=csv|xlsx
     *
     * Response được ghi dần theo từng lô. Vì thế quyền phải được kiểm TRƯỚC khi
     * gửi header tải file: sau byte đầu tiên thì không thể trả lỗi JSON nữa.
     */
    async exportSubscriptions(req, res) {
        const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';

        try {
            membershipExportService.assertCanExport(req.membershipAdminAccess);
        } catch (error) {
            return sendError(res, error);
        }

        res.setHeader('Content-Type', membershipExportService.contentType(format));
        res.setHeader('Content-Disposition',
            `attachment; filename="${membershipExportService.fileName(format)}"`);
        res.setHeader('Cache-Control', 'no-store');

        try {
            await membershipExportService.stream(format, req.query, req.membershipAdminAccess, res);
        } catch (error) {
            // Lỗi giữa chừng: header đã gửi rồi nên chỉ còn cách ngắt kết nối -
            // trình duyệt sẽ báo tải hỏng thay vì nhận một file thiếu dòng mà
            // tưởng là đủ.
            console.error('membershipAnalytics.controller.exportSubscriptions error:', error);
            if (!res.headersSent) return sendError(res, error);
            return res.destroy(error);
        }
        return undefined;
    }
};
