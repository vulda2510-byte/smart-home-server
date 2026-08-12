'use strict';
const feedbackService = require('../services/feedback.service');
const navigationService = require('../services/navigation.service');
const profileService = require('../services/profile.service');
const aboutService = require('../services/about.service');

/**
 * KHÔNG import Model ở tầng này và KHÔNG có một dòng quy tắc nghiệp vụ nào.
 *
 * Controller chỉ: nhận request -> gọi service -> dịch kết quả sang HTTP.
 * Ai được gửi, khách phải qua thử thách gì, 24 giờ tính từ đâu, trạng thái nào
 * đi tới trạng thái nào - tất cả nằm ở feedback.service.
 */

/**
 * Thân request, luôn là một object.
 * Express 5 KHÔNG tự đặt req.body = {} nữa: một PATCH không kèm Content-Type
 * sẽ để req.body là undefined và `req.body.status` ném TypeError -> 500 thay
 * cho 400 đúng.
 */
const bodyOf = req => req.body || {};

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('feedback.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback
  });
}

/**
 * Ngữ cảnh kỹ thuật của request.
 *
 * Đọc req ở ĐÂY chứ không truyền cả req xuống service - service phải dùng được
 * mà không cần biết Express tồn tại.
 */
function contextOf(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const ipAddress = (forwarded ? String(forwarded).split(',')[0] : '').trim()
    || req.ip
    || (req.socket && req.socket.remoteAddress)
    || null;

  return {
    ipAddress,
    userAgent: req.headers['user-agent'] || null,
    pageUrl: req.headers.referer || null
  };
}

class FeedbackController {
  // ==================================================================
  // A. TRANG WEB (EJS)
  // ==================================================================

  /**
   * GET /support/feedback - trang công khai.
   * Khách và thành viên đều vào được; view chỉ đổi phần thông tin liên hệ.
   */
  async renderPublicPage(req, res, next) {
    try {
      const access = req.feedbackAccess || null;
      const signedIn = !!(access && access.userId);

      res.render('support/feedback', {
        title: 'Send Feedback - James Thew',
        categories: feedbackService.categories,
        withdrawWindowHours: feedbackService.withdrawWindowHours,
        supportEmail: aboutService.getSupportEmail(),
        signedIn,
        // Thành viên không bị hỏi lại thông tin liên hệ.
        contact: signedIn
          ? { name: res.locals.user.username, email: res.locals.user.email }
          : null
      });
    } catch (error) {
      console.error('feedback.controller.renderPublicPage error:', error);
      next(error);
    }
  }

  /**
   * GET /profile/feedback - góp ý của chính người dùng.
   * Dùng đúng layout Profile (dashboard-wrapper + member-sidebar) như các mục
   * còn lại; quyền do requireAuth ở tầng route.
   */
  async renderProfilePage(req, res, next) {
    try {
      const data = await profileService.getDashboardData(res.locals.user.id);
      if (!data) return res.redirect('/logout');

      res.render('profile/feedback', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'feedback',
        title: 'My Feedback - James Thew',
        categories: feedbackService.categories,
        statusOptions: feedbackService.statusOptions,
        statusLabels: feedbackService.statusLabels,
        withdrawWindowHours: feedbackService.withdrawWindowHours
      });
    } catch (error) {
      console.error('feedback.controller.renderProfilePage error:', error);
      next(error);
    }
  }

  /**
   * GET /admin/feedback - hộp thư quản trị.
   * Quyền do authorize('admin') ở tầng route và assertIsAdmin ở tầng service.
   */
  async renderAdminPage(req, res, next) {
    try {
      const data = await profileService.getDashboardData(res.locals.user.id);
      if (!data) return res.redirect('/logout');

      res.render('admin/feedback', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'admin-feedback',
        title: 'Feedback - James Thew',
        categories: feedbackService.categories,
        statusOptions: feedbackService.statusOptions,
        statusLabels: feedbackService.statusLabels,
        sortOptions: feedbackService.sortOptions,
        bulkActions: feedbackService.bulkActions,
        supportEmail: feedbackService.supportEmail
      });
    } catch (error) {
      console.error('feedback.controller.renderAdminPage error:', error);
      next(error);
    }
  }

  // ==================================================================
  // B. API - GỬI GÓP Ý
  // ==================================================================

  /** GET /api/v1/feedback/captcha - thử thách chống spam cho khách. */
  async getCaptcha(req, res) {
    try {
      return res.status(200).json({ success: true, data: await feedbackService.issueCaptcha() });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/feedback - khách và thành viên đều gọi được. */
  async create(req, res) {
    try {
      const feedback = await feedbackService.submit(
        bodyOf(req), req.feedbackAccess, contextOf(req)
      );
      return res.status(201).json({
        success: true,
        message: 'Thank you for your feedback.',
        data: feedback
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // C. API - GÓP Ý CỦA CHÍNH NGƯỜI DÙNG
  // ==================================================================

  /** GET /api/v1/feedback/mine */
  async getMine(req, res) {
    try {
      const result = await feedbackService.findAllForOwner(req.query, req.feedbackAccess);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/feedback/:id/withdraw */
  async withdraw(req, res) {
    try {
      const feedback = await feedbackService.withdraw(req.params.id, req.feedbackAccess);
      return res.status(200).json({
        success: true,
        message: 'Your feedback has been withdrawn.',
        data: feedback
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // D. API - QUẢN TRỊ
  // ==================================================================

  /** GET /api/v1/feedback/admin */
  async getAllForAdmin(req, res) {
    try {
      const result = await feedbackService.findAllForAdmin(req.query, req.feedbackAccess);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/feedback/admin/summary */
  async getSummary(req, res) {
    try {
      const summary = await feedbackService.getSummary(req.query, req.feedbackAccess);
      return res.status(200).json({ success: true, data: summary });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/feedback/:id */
  async getById(req, res) {
    try {
      const feedback = await feedbackService.getByIdForAdmin(req.params.id, req.feedbackAccess);
      return res.status(200).json({ success: true, data: feedback });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/feedback/:id/status */
  async changeStatus(req, res) {
    try {
      const feedback = await feedbackService.changeStatus(
        req.params.id, bodyOf(req).status, req.feedbackAccess
      );
      return res.status(200).json({ success: true, data: feedback });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/feedback/:id/reply */
  async reply(req, res) {
    try {
      const feedback = await feedbackService.reply(
        req.params.id, bodyOf(req).message, req.feedbackAccess
      );
      return res.status(200).json({
        success: true,
        message: 'Reply sent.',
        data: feedback
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PUT /api/v1/feedback/:id/note - ghi chú nội bộ. */
  async saveNote(req, res) {
    try {
      const feedback = await feedbackService.saveNote(
        req.params.id, bodyOf(req).note, req.feedbackAccess
      );
      return res.status(200).json({ success: true, data: feedback });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/feedback/bulk */
  async bulkAction(req, res) {
    try {
      const result = await feedbackService.bulkAction(
        bodyOf(req).ids, bodyOf(req).action, req.feedbackAccess
      );
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/feedback/:id/history (Sprint 7, Phần 4).
   *
   * Timeline + lịch sử trả lời + lịch sử thông báo trong MỘT lần đọc bảng.
   * Dùng cho CẢ trang Profile lẫn khung chi tiết của admin: service tự quyết
   * định có kèm ghi chú nội bộ hay không dựa trên quyền người gọi, nên hai nơi
   * không cần hai endpoint khác nhau.
   */
  async getHistory(req, res) {
    try {
      const history = await feedbackService.getHistory(req.params.id, req.feedbackAccess);
      return res.status(200).json({ success: true, data: history });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** DELETE /api/v1/feedback/:id - xoá mềm. */
  // ------------------------------------------------------------------
  // Vòng đời (Epic 1, Sprint B Phần 3.4).
  // Controller không tự đổi trạng thái - service -> adapter -> engine.
  // ------------------------------------------------------------------

  async getTrash(req, res) {
    try {
      const rows = await feedbackService.findTrash(req.feedbackAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async restore(req, res) {
    try {
      const result = await feedbackService.restore(req.params.id, req.feedbackAccess);
      return res.status(200).json({
        success: true, message: 'Feedback restored.', data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async getLifecycleTimeline(req, res) {
    try {
      const rows = await feedbackService.getLifecycleTimeline(req.params.id, req.feedbackAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async remove(req, res) {
    try {
      const result = await feedbackService.softDelete(req.params.id, req.feedbackAccess);
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }
}

module.exports = new FeedbackController();
