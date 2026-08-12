'use strict';
const contactService = require('../services/contact.service');
const navigationService = require('../services/navigation.service');
const profileService = require('../services/profile.service');
const aboutService = require('../services/about.service');

/**
 * KHÔNG import Model ở tầng này và KHÔNG có một dòng quy tắc nghiệp vụ nào.
 *
 * Controller chỉ: nhận request -> gọi service -> dịch kết quả sang HTTP.
 * Ai được gửi, khách phải qua thử thách gì, 24 giờ tính từ đâu, trạng thái nào
 * đi tới trạng thái nào - tất cả nằm ở contact.service.
 */

/**
 * Thân request, luôn là một object.
 * Express 5 KHÔNG tự đặt req.body = {} nữa: một PATCH không kèm Content-Type sẽ
 * để req.body là undefined và `req.body.status` ném TypeError -> 500 thay cho
 * 400 đúng.
 */
const bodyOf = req => req.body || {};

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('contact.controller error:', error);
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

class ContactController {
  // ==================================================================
  // A. TRANG WEB (EJS)
  // ==================================================================

  /**
   * GET /support/contact - trang công khai.
   * Khách và thành viên đều vào được; view chỉ đổi phần thông tin liên hệ.
   */
  async renderPublicPage(req, res, next) {
    try {
      const access = req.contactAccess || null;
      const signedIn = !!(access && access.userId);

      res.render('support/contact', {
        title: 'Contact Support - James Thew',
        categories: contactService.categories,
        withdrawWindowHours: contactService.withdrawWindowHours,
        supportEmail: aboutService.getSupportEmail(),
        signedIn,
        // Thành viên không bị hỏi lại thông tin liên hệ.
        contact: signedIn
          ? { name: res.locals.user.username, email: res.locals.user.email }
          : null
      });
    } catch (error) {
      console.error('contact.controller.renderPublicPage error:', error);
      next(error);
    }
  }

  /**
   * GET /profile/contact - yêu cầu của chính người dùng.
   * Dùng đúng layout Profile (dashboard-wrapper + member-sidebar) như các mục còn
   * lại; quyền do requireAuth ở tầng route.
   */
  async renderProfilePage(req, res, next) {
    try {
      const data = await profileService.getDashboardData(res.locals.user.id);
      if (!data) return res.redirect('/logout');

      res.render('profile/contact', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'contact',
        title: 'My Contact Requests - James Thew',
        categories: contactService.categories,
        statusOptions: contactService.statusOptions,
        statusLabels: contactService.statusLabels,
        withdrawWindowHours: contactService.withdrawWindowHours
      });
    } catch (error) {
      console.error('contact.controller.renderProfilePage error:', error);
      next(error);
    }
  }

  /**
   * GET /admin/contact - hộp thư quản trị.
   * Quyền do authorize('admin') ở tầng route và assertIsAdmin ở tầng service.
   */
  async renderAdminPage(req, res, next) {
    try {
      const data = await profileService.getDashboardData(res.locals.user.id);
      if (!data) return res.redirect('/logout');

      res.render('admin/contact', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'admin-contact',
        title: 'Contact Requests - James Thew',
        categories: contactService.categories,
        statusOptions: contactService.statusOptions,
        statusLabels: contactService.statusLabels,
        sortOptions: contactService.sortOptions,
        bulkActions: contactService.bulkActions,
        supportEmail: contactService.supportEmail
      });
    } catch (error) {
      console.error('contact.controller.renderAdminPage error:', error);
      next(error);
    }
  }

  // ==================================================================
  // B. API - GỬI YÊU CẦU
  // ==================================================================

  /** GET /api/v1/contact/captcha - thử thách chống spam cho khách. */
  async getCaptcha(req, res) {
    try {
      return res.status(200).json({ success: true, data: await contactService.issueCaptcha() });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/contact - khách và thành viên đều gọi được. */
  async create(req, res) {
    try {
      const contact = await contactService.submit(
        bodyOf(req), req.contactAccess, contextOf(req)
      );
      return res.status(201).json({
        success: true,
        message: `Thank you for contacting us. Your ticket number is ${contact.ticketNumber}.`,
        data: contact
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // C. API - YÊU CẦU CỦA CHÍNH NGƯỜI DÙNG
  // ==================================================================

  /** GET /api/v1/contact/mine */
  async getMine(req, res) {
    try {
      const result = await contactService.findAllForOwner(req.query, req.contactAccess);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/contact/:id/withdraw */
  async withdraw(req, res) {
    try {
      const contact = await contactService.withdraw(req.params.id, req.contactAccess);
      return res.status(200).json({
        success: true,
        message: 'Your contact request has been withdrawn.',
        data: contact
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // D. API - QUẢN TRỊ
  // ==================================================================

  /** GET /api/v1/contact/admin */
  async getAllForAdmin(req, res) {
    try {
      const result = await contactService.findAllForAdmin(req.query, req.contactAccess);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/contact/admin/summary */
  async getSummary(req, res) {
    try {
      const summary = await contactService.getSummary(req.query, req.contactAccess);
      return res.status(200).json({ success: true, data: summary });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/contact/:id */
  async getById(req, res) {
    try {
      const contact = await contactService.getByIdForAdmin(req.params.id, req.contactAccess);
      return res.status(200).json({ success: true, data: contact });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/contact/:id/status */
  async changeStatus(req, res) {
    try {
      const contact = await contactService.changeStatus(
        req.params.id, bodyOf(req).status, req.contactAccess
      );
      return res.status(200).json({ success: true, data: contact });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/contact/:id/reply */
  async reply(req, res) {
    try {
      const contact = await contactService.reply(
        req.params.id, bodyOf(req).message, req.contactAccess
      );
      return res.status(200).json({
        success: true,
        message: 'Reply sent.',
        data: contact
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PUT /api/v1/contact/:id/note - ghi chú nội bộ. */
  async saveNote(req, res) {
    try {
      const contact = await contactService.saveNote(
        req.params.id, bodyOf(req).note, req.contactAccess
      );
      return res.status(200).json({ success: true, data: contact });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/contact/bulk */
  async bulkAction(req, res) {
    try {
      const result = await contactService.bulkAction(
        bodyOf(req).ids, bodyOf(req).action, req.contactAccess
      );
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/contact/:id/history (Sprint 7, Phần 4).
   *
   * Timeline + lịch sử trả lời + lịch sử thông báo trong MỘT lần đọc bảng.
   * Dùng cho CẢ trang Profile lẫn khung chi tiết của admin: service tự quyết
   * định có kèm ghi chú nội bộ hay không dựa trên quyền người gọi, nên hai nơi
   * không cần hai endpoint khác nhau.
   */
  async getHistory(req, res) {
    try {
      const history = await contactService.getHistory(req.params.id, req.contactAccess);
      return res.status(200).json({ success: true, data: history });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** DELETE /api/v1/contact/:id - xoá mềm. */
  // ------------------------------------------------------------------
  // Vòng đời (Epic 1, Sprint B Phần 3.4).
  // Controller không tự đổi trạng thái - service -> adapter -> engine.
  // ------------------------------------------------------------------

  async getTrash(req, res) {
    try {
      const rows = await contactService.findTrash(req.contactAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async restore(req, res) {
    try {
      const result = await contactService.restore(req.params.id, req.contactAccess);
      return res.status(200).json({
        success: true, message: 'Contact request restored.', data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async getLifecycleTimeline(req, res) {
    try {
      const rows = await contactService.getLifecycleTimeline(req.params.id, req.contactAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async remove(req, res) {
    try {
      const result = await contactService.softDelete(req.params.id, req.contactAccess);
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }
}

module.exports = new ContactController();
