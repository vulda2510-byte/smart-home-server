'use strict';
const announcementService = require('../services/announcement.service');
const navigationService = require('../services/navigation.service');
const profileService = require('../services/profile.service');

/**
 * KHÔNG import Model ở tầng này và KHÔNG có một dòng quy tắc nghiệp vụ nào.
 *
 * Controller chỉ: nhận request -> gọi service -> dịch kết quả sang HTTP.
 * Ai được gửi loại thông báo nào, hạn mức bao nhiêu, ai được chọn kênh Email -
 * tất cả nằm ở announcement.service (xem ma trận quyền ở đầu file đó).
 */

/**
 * Thân request, luôn là một object.
 *
 * Express 5 KHÔNG tự đặt req.body = {} nữa: một PATCH không kèm Content-Type
 * (ví dụ "Approve" - thao tác không cần dữ liệu gì) sẽ để req.body là
 * undefined, và `req.body.channel` ném TypeError -> 500 thay cho 403/200 đúng.
 */
const bodyOf = req => req.body || {};

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('announcement.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback
  });
}

class AnnouncementController {
  // ==================================================================
  // A. TRANG WEB (EJS)
  // ==================================================================

  /**
   * GET /profile/announcements - Profile > Announcement.
   *
   * KHÔNG phải trang Announcement độc lập: nó dùng đúng layout Profile
   * (dashboard-wrapper + member-sidebar) như My Recipes / Contest Center.
   */
  async renderProfilePage(req, res, next) {
    try {
      const userId = res.locals.user.id;
      const data = await profileService.getDashboardData(userId);
      if (!data) return res.redirect('/logout');

      const access = req.announcementAccess;
      const [overview, settings] = await Promise.all([
        announcementService.getOverview(access),
        announcementService.getSettings(access)
      ]);

      res.render('profile/announcements', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'announcements',
        title: 'Announcements - James Thew',
        access,
        overview,
        settings,
        typeOptions: announcementService.typeOptions,
        statusOptions: announcementService.statusOptions,
        // Loại người dùng NÀY được gửi - view chỉ vẽ, không tự tính quyền.
        allowedTypes: await announcementService.allowedTypesFor(access),
        retentionDays: await announcementService.getRetentionDays()
      });
    } catch (error) {
      if (error.status === 401) return res.redirect('/login');
      console.error('announcement.controller.renderProfilePage error:', error);
      next(error);
    }
  }

  /** GET /admin/announcements - trang quản trị (authorize('admin') ở tầng route). */
  async renderAdminPage(req, res, next) {
    try {
      const data = await profileService.getDashboardData(res.locals.user.id);
      if (!data) return res.redirect('/logout');

      res.render('admin/announcements', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'admin-announcements',
        title: 'Announcements - James Thew',
        typeOptions: announcementService.typeOptions,
        statusOptions: announcementService.statusOptions,
        channelOptions: announcementService.channelOptions,
        supportEmail: announcementService.supportEmail,
        retentionDays: await announcementService.getRetentionDays()
      });
    } catch (error) {
      console.error('announcement.controller.renderAdminPage error:', error);
      next(error);
    }
  }

  // ==================================================================
  // B. HỘP THÔNG BÁO CỦA NGƯỜI DÙNG (chuông + trang Profile)
  // ==================================================================

  // GET /api/v1/announcements/inbox
  async getInbox(req, res) {
    try {
      const result = await announcementService.getInbox(req.announcementAccess, {
        tab: req.query.tab,
        type: req.query.type,
        page: req.query.page,
        limit: req.query.limit
      });
      return res.json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/announcements/unread-count - số cho chấm đỏ trên chuông.
   * Guest luôn nhận 0 chứ không phải 401: chuông không hiện với khách, và một
   * lời gọi lạc không nên làm bẩn console của họ.
   */
  async getUnreadCount(req, res) {
    try {
      const unread = await announcementService.getUnreadCount(req.announcementAccess);
      return res.json({ success: true, unread });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/announcements/inbox/:id/read
  async markRead(req, res) {
    try {
      const result = await announcementService.markRead(req.params.id, req.announcementAccess);
      return res.json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/announcements/inbox/read-all
  async markAllRead(req, res) {
    try {
      const result = await announcementService.markAllRead(req.announcementAccess);
      return res.json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // DELETE /api/v1/announcements/inbox/:id - chỉ xoá khỏi hộp của chính mình.
  async deleteFromInbox(req, res) {
    try {
      await announcementService.deleteFromInbox(req.params.id, req.announcementAccess);
      return res.json({ success: true, message: 'Announcement removed from your inbox.' });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // C. TUỲ CHỌN NHẬN
  // ==================================================================

  async getSettings(req, res) {
    try {
      const settings = await announcementService.getSettings(req.announcementAccess);
      return res.json({ success: true, data: settings });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async updateSettings(req, res) {
    try {
      const settings = await announcementService.updateSettings(bodyOf(req), req.announcementAccess);
      return res.json({ success: true, data: settings, message: 'Announcement settings saved.' });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // D. GỬI & THEO DÕI THÔNG BÁO CỦA CHÍNH MÌNH
  // ==================================================================

  // POST /api/v1/announcements
  async create(req, res) {
    try {
      const created = await announcementService.create(bodyOf(req), req.announcementAccess);
      const data = announcementService.presentAnnouncement(created);
      return res.status(201).json({
        success: true,
        data,
        message: data.status === 'published'
          ? 'Announcement published.'
          : 'Announcement submitted. An administrator will review it before it is published.'
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/announcements/mine
  async getMine(req, res) {
    try {
      const result = await announcementService.getMySubmissions(req.announcementAccess, {
        status: req.query.status,
        page: req.query.page,
        limit: req.query.limit,
        search: req.query.search,
        sort: req.query.sort
      });
      return res.json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/announcements/overview
  async getOverview(req, res) {
    try {
      const overview = await announcementService.getOverview(req.announcementAccess);
      return res.json({ success: true, data: overview });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/announcements/quota
  async getQuota(req, res) {
    try {
      const quota = await announcementService.getQuota(req.announcementAccess);
      return res.json({ success: true, data: quota });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // E. QUẢN TRỊ (quyền do service kiểm tra - assertIsAdmin)
  // ==================================================================

  async getAllForAdmin(req, res) {
    try {
      const result = await announcementService.findAllForAdmin({
        status: req.query.status,
        type: req.query.type,
        channel: req.query.channel,
        source: req.query.source,
        search: req.query.search,
        page: req.query.page,
        limit: req.query.limit,
        sort: req.query.sort
      }, req.announcementAccess);
      return res.json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async getAdminSummary(req, res) {
    try {
      const data = await announcementService.getAdminSummary(req.announcementAccess);
      return res.json({ success: true, data });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async approve(req, res) {
    try {
      const updated = await announcementService.approve(req.params.id, req.announcementAccess, {
        channel: bodyOf(req).channel || null
      });
      return res.json({
        success: true,
        data: announcementService.presentAnnouncement(updated),
        message: 'Announcement approved.'
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async publish(req, res) {
    try {
      const updated = await announcementService.publish(req.params.id, req.announcementAccess, {
        channel: bodyOf(req).channel || null
      });
      return res.json({
        success: true,
        data: announcementService.presentAnnouncement(updated),
        message: 'Announcement published.'
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async reject(req, res) {
    try {
      const updated = await announcementService.reject(
        req.params.id, bodyOf(req).reason, req.announcementAccess
      );
      return res.json({
        success: true,
        data: announcementService.presentAnnouncement(updated),
        message: 'Announcement rejected.'
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async archive(req, res) {
    try {
      const updated = await announcementService.archive(req.params.id, req.announcementAccess);
      return res.json({
        success: true,
        data: announcementService.presentAnnouncement(updated),
        message: 'Announcement archived.'
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async remove(req, res) {
    try {
      await announcementService.delete(req.params.id, req.announcementAccess);
      return res.json({ success: true, message: 'Announcement deleted.' });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ------------------------------------------------------------------
  // Vòng đời (Epic 1, Sprint B Phần 3.5).
  // Controller KHÔNG bao giờ tự ghi trạng thái - service -> adapter -> engine.
  // ------------------------------------------------------------------

  /** GET /api/v1/announcements/trash */
  async getTrash(req, res) {
    try {
      const rows = await announcementService.findTrash(req.announcementAccess);
      return res.json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/announcements/:id/restore */
  async restore(req, res) {
    try {
      const result = await announcementService.restore(req.params.id, req.announcementAccess);
      return res.json({ success: true, message: 'Announcement restored.', data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** DELETE /api/v1/announcements/:id/purge - xoá vĩnh viễn, kéo theo người nhận. */
  async purge(req, res) {
    try {
      const result = await announcementService.purge(req.params.id, req.announcementAccess);
      return res.json({
        success: true, message: 'Announcement permanently deleted.', data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/announcements/:id/lifecycle */
  async getLifecycleTimeline(req, res) {
    try {
      const rows = await announcementService.getLifecycleTimeline(
        req.params.id, req.announcementAccess
      );
      return res.json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }
}

module.exports = new AnnouncementController();
