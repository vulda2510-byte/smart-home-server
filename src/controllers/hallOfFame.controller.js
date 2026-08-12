'use strict';
const hallOfFameService = require('../services/hallOfFame.service');
const navigationService = require('../services/navigation.service');
const profileService = require('../services/profile.service');

/**
 * KHÔNG import Model ở tầng này và KHÔNG có một dòng quy tắc nghiệp vụ nào.
 *
 * Controller chỉ: nhận request -> gọi service -> dịch kết quả sang HTTP.
 * Ai được sửa gì, cột nào sửa được, thu hồi rồi có publish được không - tất cả
 * nằm ở hallOfFame.service (xem ghi chú đầu file đó).
 */

/**
 * Thân request, luôn là một object.
 * Express 5 KHÔNG tự đặt req.body = {} nữa: một PATCH không kèm Content-Type
 * (ví dụ "Feature" - thao tác không cần dữ liệu) sẽ để req.body là undefined,
 * và `req.body.sendEmail` ném TypeError -> 500 thay cho 403/200 đúng.
 */
const bodyOf = req => req.body || {};

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('hallOfFame.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback
  });
}

// Cờ "gửi kèm email" - CHỈ admin tới được các route này (service chặn), nên ở
// đây chỉ cần chuẩn hoá kiểu.
const emailOpt = req => ({ sendEmail: bodyOf(req).sendEmail === true || bodyOf(req).sendEmail === 'true' });

class HallOfFameController {
  // ==================================================================
  // A. TRANG WEB (EJS)
  // ==================================================================

  /**
   * GET /admin/hall-of-fame - trang quản trị.
   * Dùng đúng layout Profile (dashboard-wrapper + member-sidebar) như Contest
   * Management / Announcements; quyền do authorize('admin') ở tầng route.
   */
  async renderAdminPage(req, res, next) {
    try {
      const data = await profileService.getDashboardData(res.locals.user.id);
      if (!data) return res.redirect('/logout');

      const options = await hallOfFameService.getFilterOptions(req.hallOfFameAccess);

      res.render('admin/hall-of-fame', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'admin-hall-of-fame',
        title: 'Hall of Fame - James Thew',
        years: options.years,
        categories: options.categories,
        rankOptions: options.ranks,
        visibilityOptions: options.visibility,
        sortOptions: options.sorts,
        rankLabels: options.ranks.map(r => ({ rank: r, label: hallOfFameService.rankLabel(r) }))
      });
    } catch (error) {
      console.error('hallOfFame.controller.renderAdminPage error:', error);
      next(error);
    }
  }

  /**
   * GET /contests/winners - trang Hall of Fame công khai.
   *
   * Trước đây app.js render thẳng view này nên bộ lọc "Năm" phải ghi cứng
   * 2025/2026 trong markup. Đi qua controller để danh sách năm và hạng sinh
   * từ dữ liệu thật, đúng chuỗi Route -> Controller -> Service -> Repository.
   */
  async renderPublicPage(req, res, next) {
    try {
      const options = await hallOfFameService.getPublicFilterOptions();
      res.render('contests/winners', {
        title: 'Contest Winners',
        years: options.years,
        categories: options.categories,
        rankLabels: options.rankLabels
      });
    } catch (error) {
      console.error('hallOfFame.controller.renderPublicPage error:', error);
      next(error);
    }
  }

  // ==================================================================
  // B. ĐỌC
  // ==================================================================

  // GET /api/v1/hall-of-fame - công khai (service ép cứng active + public).
  async getPublic(req, res) {
    try {
      const result = await hallOfFameService.findAllForPublic({
        page: req.query.page,
        limit: req.query.limit,
        search: req.query.search,
        rank: req.query.rank,
        year: req.query.year,
        category: req.query.category,
        contestId: req.query.contestId,
        featured: req.query.featured,
        sort: req.query.sort
      });
      return res.json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/hall-of-fame/admin - toàn bộ, kể cả ẩn và đã thu hồi.
  async getAllForAdmin(req, res) {
    try {
      const result = await hallOfFameService.findAllForAdmin({
        page: req.query.page,
        limit: req.query.limit,
        search: req.query.search,
        rank: req.query.rank,
        year: req.query.year,
        category: req.query.category,
        contestId: req.query.contestId,
        featured: req.query.featured,
        visibility: req.query.visibility,
        sort: req.query.sort
      }, req.hallOfFameAccess);
      return res.json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/hall-of-fame/admin/summary
  async getSummary(req, res) {
    try {
      const data = await hallOfFameService.getSummary(req.hallOfFameAccess);
      return res.json({ success: true, data });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/hall-of-fame/:id - xem một mục (View).
  async getById(req, res) {
    try {
      const data = await hallOfFameService.getByIdForAdmin(req.params.id, req.hallOfFameAccess);
      return res.json({ success: true, data });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // C. GHI - chỉ nội dung TRƯNG BÀY. Hall of Fame không tạo được người thắng.
  // ==================================================================

  // PUT /api/v1/hall-of-fame/:id - Edit.
  async update(req, res) {
    try {
      const data = await hallOfFameService.update(
        req.params.id, bodyOf(req), req.hallOfFameAccess, emailOpt(req)
      );
      return res.json({ success: true, data, message: 'Hall of Fame entry updated.' });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/hall-of-fame/:id/publish
  async publish(req, res) {
    try {
      const data = await hallOfFameService.publish(req.params.id, req.hallOfFameAccess, emailOpt(req));
      return res.json({ success: true, data, message: 'Winner published to the Hall of Fame.' });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/hall-of-fame/:id/hide
  async hide(req, res) {
    try {
      const data = await hallOfFameService.hide(req.params.id, req.hallOfFameAccess, emailOpt(req));
      return res.json({ success: true, data, message: 'Winner hidden from the public page.' });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/hall-of-fame/:id/feature
  async feature(req, res) {
    try {
      const data = await hallOfFameService.feature(req.params.id, req.hallOfFameAccess, emailOpt(req));
      return res.json({ success: true, data, message: 'Winner featured.' });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/hall-of-fame/:id/unfeature
  async unfeature(req, res) {
    try {
      const data = await hallOfFameService.unfeature(req.params.id, req.hallOfFameAccess, emailOpt(req));
      return res.json({ success: true, data, message: 'Winner is no longer featured.' });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/hall-of-fame/:id/revoke - xoá MỀM, cuộc thi giữ lịch sử.
  async revoke(req, res) {
    try {
      const data = await hallOfFameService.revoke(
        req.params.id, bodyOf(req).reason, req.hallOfFameAccess, emailOpt(req)
      );
      return res.json({ success: true, data, message: 'Award revoked.' });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/hall-of-fame/:id/restore
  async restore(req, res) {
    try {
      const data = await hallOfFameService.restore(req.params.id, req.hallOfFameAccess, emailOpt(req));
      return res.json({ success: true, data, message: 'Award restored.' });
    } catch (error) {
      return sendError(res, error);
    }
  }
}

module.exports = new HallOfFameController();
