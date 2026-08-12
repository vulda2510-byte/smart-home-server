'use strict';
const supportCenterService = require('../services/supportCenter.service');
const navigationService = require('../services/navigation.service');
const profileService = require('../services/profile.service');

/**
 * KHÔNG import Model ở tầng này và KHÔNG có một dòng quy tắc nghiệp vụ nào.
 *
 * Controller chỉ: nhận request -> gọi service -> dịch kết quả sang HTTP. Quyền
 * admin do authorize('admin') ở tầng route và assertIsAdmin bên trong hai
 * service con quyết định.
 */

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('supportCenter.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback
  });
}

class SupportCenterController {
  // ==================================================================
  // A. TRANG WEB (EJS)
  // ==================================================================

  /**
   * GET /admin/support-center - bảng số liệu hợp nhất.
   * Dùng đúng layout, sidebar và thẻ thống kê của các trang quản trị khác.
   */
  async renderAdminPage(req, res, next) {
    try {
      const data = await profileService.getDashboardData(res.locals.user.id);
      if (!data) return res.redirect('/logout');

      res.render('admin/support-center', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'admin-support-center',
        title: 'Support Center - James Thew',
        statusLabels: supportCenterService.statusLabels,
        feedbackCategories: supportCenterService.feedbackCategories,
        contactCategories: supportCenterService.contactCategories
      });
    } catch (error) {
      console.error('supportCenter.controller.renderAdminPage error:', error);
      next(error);
    }
  }

  // ==================================================================
  // B. API
  // ==================================================================

  /** GET /api/v1/support-center/summary - số liệu cho toàn bộ thẻ thống kê. */
  async getDashboard(req, res) {
    try {
      const data = await supportCenterService.getDashboard(req.query, req.supportAccess);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/support-center/lookup?ticket=FB-...
   *
   * Một ô nhập cho cả hai module. KHÔNG có requireAuthApi ở tầng route vì service
   * tự phân quyền: admin tra được mọi phiếu, thành viên chỉ tra được phiếu của
   * chính mình, khách không tra được gì (nhận 401 từ assertSignedIn).
   */
  async lookupTicket(req, res) {
    try {
      const result = await supportCenterService.lookupTicket(req.query.ticket, req.supportAccess);
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }
}

module.exports = new SupportCenterController();
