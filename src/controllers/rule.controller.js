'use strict';
const ruleService = require('../services/rule.service');
const navigationService = require('../services/navigation.service');
const profileService = require('../services/profile.service');

/**
 * KHÔNG import Model ở tầng này và KHÔNG có một dòng quy tắc nghiệp vụ nào.
 *
 * Controller chỉ: nhận request -> gọi service -> dịch kết quả sang HTTP. Nhóm
 * nào hợp lệ, mục mới xuống đâu, ai được xuất bản - tất cả nằm ở rule.service.
 */

/**
 * Thân request, luôn là một object.
 * Express 5 KHÔNG tự đặt req.body = {} nữa: một PATCH không kèm Content-Type sẽ
 * để req.body là undefined và `req.body.published` ném TypeError -> 500 thay cho
 * 400 đúng.
 */
const bodyOf = req => req.body || {};

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('rule.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback
  });
}

class RuleController {
  // ==================================================================
  // A. TRANG CÔNG KHAI (EJS)
  // ==================================================================

  /**
   * GET /rules - trang tổng, ba lối vào ba nhóm.
   * Công khai: khách chưa đăng nhập vẫn phải đọc được luật.
   */
  async renderIndex(req, res, next) {
    try {
      const groups = await ruleService.getOverview();

      res.render('rules/index', {
        title: 'Rules - James Thew',
        groups
      });
    } catch (error) {
      console.error('rule.controller.renderIndex error:', error);
      next(error);
    }
  }

  /**
   * GET /rules/:slug - một nhóm quy định.
   *
   * Đường dẫn lạ rơi vào 404 chuẩn của ứng dụng (service ném lỗi 404), không
   * dựng ra một trang rỗng trông như thật.
   */
  async renderType(req, res, next) {
    try {
      const page = await ruleService.getRulePage(req.params.slug, req.query);

      res.render('rules/type', {
        title: `${page.title} - James Thew`,
        page,
        // Ba lối đi luôn có mặt để chuyển qua lại giữa các nhóm mà không phải
        // quay về trang tổng.
        groups: ruleService.types
      });
    } catch (error) {
      if (error && error.status === 404) return next();
      console.error('rule.controller.renderType error:', error);
      next(error);
    }
  }

  /**
   * GET /admin/rules - trang quản lý DUY NHẤT cho cả ba nhóm.
   * Quyền do authorize('admin') ở tầng route và assertIsAdmin ở tầng service.
   */
  async renderAdminPage(req, res, next) {
    try {
      const data = await profileService.getDashboardData(res.locals.user.id);
      if (!data) return res.redirect('/logout');

      res.render('admin/rules', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'admin-rules',
        title: 'Rule Management - James Thew',
        types: ruleService.types,
        categories: ruleService.categories,
        sortOptions: ruleService.sortOptions,
        bulkActions: ruleService.bulkActions
      });
    } catch (error) {
      console.error('rule.controller.renderAdminPage error:', error);
      next(error);
    }
  }

  // ==================================================================
  // B. API CÔNG KHAI
  // ==================================================================

  /** GET /api/v1/rules/overview - ba thẻ nhóm. */
  async getOverview(req, res) {
    try {
      const groups = await ruleService.getOverview();
      return res.status(200).json({ success: true, data: groups });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/rules/type/:slug - toàn bộ một nhóm đã xuất bản.
   *
   * Không có requireAuthApi: quy định là nội dung công khai. Service ép
   * publishedOnly nên mục nháp không bao giờ lọt ra đây.
   */
  async getByType(req, res) {
    try {
      const page = await ruleService.getRulePage(req.params.slug, req.query);
      return res.status(200).json({ success: true, data: page });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // C. API QUẢN TRỊ
  // ==================================================================

  /** GET /api/v1/rules/admin */
  async getAllForAdmin(req, res) {
    try {
      const result = await ruleService.findAllForAdmin(req.query, req.ruleAccess);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/rules/admin/summary */
  async getSummary(req, res) {
    try {
      const summary = await ruleService.getSummary(req.ruleAccess);
      return res.status(200).json({ success: true, data: summary });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/rules/:id */
  async getById(req, res) {
    try {
      const rule = await ruleService.getByIdForAdmin(req.params.id, req.ruleAccess);
      return res.status(200).json({ success: true, data: rule });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/rules */
  async create(req, res) {
    try {
      const rule = await ruleService.create(bodyOf(req), req.ruleAccess);
      return res.status(201).json({
        success: true,
        message: 'Rule created.',
        data: rule
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/rules/:id */
  async update(req, res) {
    try {
      const rule = await ruleService.update(req.params.id, bodyOf(req), req.ruleAccess);
      return res.status(200).json({
        success: true,
        message: 'Rule updated.',
        data: rule
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/rules/:id/published - xuất bản hoặc gỡ xuống. */
  async setPublished(req, res) {
    try {
      const published = bodyOf(req).published;
      const rule = await ruleService.setPublished(req.params.id, published, req.ruleAccess);
      return res.status(200).json({
        success: true,
        message: rule.published ? 'Rule published.' : 'Rule unpublished.',
        data: rule
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/rules/bulk */
  async bulkAction(req, res) {
    try {
      const result = await ruleService.bulkAction(
        bodyOf(req).ids, bodyOf(req).action, req.ruleAccess
      );
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PUT /api/v1/rules/reorder - nhận danh sách id theo đúng thứ tự mong muốn. */
  async reorder(req, res) {
    try {
      const result = await ruleService.reorder(bodyOf(req).ids, req.ruleAccess);
      return res.status(200).json({
        success: true,
        message: 'Display order saved.',
        data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** DELETE /api/v1/rules/:id - chuyển vào Thùng rác (Epic 1, Sprint B 3.1). */
  async remove(req, res) {
    try {
      const result = await ruleService.remove(req.params.id, req.ruleAccess);
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ------------------------------------------------------------------
  // Vòng đời. Controller KHÔNG tự đổi trạng thái - nó chỉ gọi service, và
  // service đi qua adapter rồi tới engine (Sprint B Phần 3.1, Bước 4).
  // ------------------------------------------------------------------

  /** GET /api/v1/rules/trash */
  async getTrash(req, res) {
    try {
      const rows = await ruleService.findTrash(req.ruleAccess, { type: req.query.type });
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/rules/:id/restore */
  async restore(req, res) {
    try {
      const result = await ruleService.restore(req.params.id, req.ruleAccess);
      return res.status(200).json({ success: true, message: 'Rule restored.', data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** DELETE /api/v1/rules/:id/purge - xoá vĩnh viễn, không hoàn tác được. */
  async purge(req, res) {
    try {
      const result = await ruleService.purge(req.params.id, req.ruleAccess);
      return res.status(200).json({
        success: true, message: 'Rule permanently deleted.', data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/rules/:id/timeline */
  async getTimeline(req, res) {
    try {
      const rows = await ruleService.getTimeline(req.params.id, req.ruleAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }
}

module.exports = new RuleController();
