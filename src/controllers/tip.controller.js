'use strict';
const fs = require('fs');
const tipService = require('../services/tip.service');
const { stripInternalLifecycleFields } = require('../utils/lifecycleFields');

// Trang từ chối truy cập kèm lời mời nâng cấp - dùng chung markup 'error' với
// module Recipes để hai module báo lỗi giống hệt nhau.
function renderUpgradeRequired(res, message) {
  return res.status(403).render('error', {
    title: 'Members Only - James Thew',
    message: message || 'Bạn cần nâng cấp gói tài khoản để sử dụng tính năng này.'
  });
}

// Chuyển lỗi có err.status thành response JSON tương ứng; lỗi không rõ -> 500.
function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('tip.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback
  });
}

class TipController {
  // ==================================================================
  // A. TRANG WEB (EJS)
  //
  // KHÔNG có trang danh sách Tips riêng: theo đề bài, Tips là module NHÚNG,
  // danh sách của nó nằm trong trang /recipes. Ở đây chỉ có chi tiết và form.
  // ==================================================================

  /**
   * GET /tips/detail/:id - trang chi tiết một tip.
   * Bản nháp trả 404 với người không phải chủ bài / admin.
   */
  async renderDetail(req, res, next) {
    try {
      const access = req.tipAccess;
      const result = await tipService.findByIdForViewer(req.params.id, access);

      if (result.state === 'not_found') {
        return res.status(404).render('error', {
          title: 'Tip Not Found - James Thew',
          message: 'Mẹo nấu ăn bạn tìm không tồn tại hoặc chưa được xuất bản.'
        });
      }

      // Tip đã được service kiểm tra chính sách xong, nên render thẳng dữ liệu
      // thay vì để client gọi lại API - EJS tự escape nên nội dung người dùng
      // nhập không thể chèn HTML vào trang.
      return res.render('recipes/tip-detail', {
        title: `${result.tip.title} - James Thew`,
        tipId: req.params.id,
        tip: stripInternalLifecycleFields(result.tip.toJSON()),
        canManage: result.canManage,
        access
      });
    } catch (error) {
      console.error('tip.controller.renderDetail error:', error);
      next(error);
    }
  }

  // GET /tips/new - form Tạo tip.
  async renderCreateForm(req, res, next) {
    try {
      // Chốt chặn server-side: Free Member không được mở form tạo bài.
      tipService.assertCanAuthor(req.tipAccess);

      const categories = await tipService.getCategories();

      res.render('recipes/tip-form', {
        title: 'Share a Cooking Tip - James Thew',
        mode: 'create',
        tip: null,
        categories,
        selectedCategoryIds: [],
        statusOptions: tipService.statusOptions,
        access: req.tipAccess
      });
    } catch (error) {
      if (error.status === 403) return renderUpgradeRequired(res, error.message);
      if (error.status === 401) return res.redirect('/login');
      console.error('tip.controller.renderCreateForm error:', error);
      next(error);
    }
  }

  /**
   * GET /tips/:id/edit - form Sửa.
   * getEditableTip ném 403/404 nếu người gọi không phải chủ bài hoặc admin,
   * nên không cần lặp lại logic quyền ở đây.
   */
  async renderEditForm(req, res, next) {
    try {
      const [tip, categories] = await Promise.all([
        tipService.getEditableTip(req.params.id, req.tipAccess),
        tipService.getCategories()
      ]);

      res.render('recipes/tip-form', {
        title: `Edit ${tip.title} - James Thew`,
        mode: 'edit',
        tip: stripInternalLifecycleFields(tip.toJSON()),
        categories,
        selectedCategoryIds: (tip.categories || []).map(c => c.id),
        statusOptions: tipService.statusOptions,
        access: req.tipAccess
      });
    } catch (error) {
      if (error.status === 404) {
        return res.status(404).render('error', {
          title: 'Tip Not Found - James Thew',
          message: 'Mẹo nấu ăn bạn muốn sửa không tồn tại.'
        });
      }
      if (error.status === 403) return renderUpgradeRequired(res, error.message);
      if (error.status === 401) return res.redirect('/login');
      console.error('tip.controller.renderEditForm error:', error);
      next(error);
    }
  }

  // ==================================================================
  // B. API (JSON)
  // ==================================================================

  /**
   * GET /api/v1/tips/admin - danh sách đầy đủ cho Tip Management.
   * Khai báo trước '/:id' ở route để không bị route động nuốt mất.
   */
  async getAllForAdmin(req, res) {
    try {
      const result = await tipService.findAllForAdmin(req.query, req.tipAccess);
      return res.status(200).json({
        success: true,
        data: result.rows,
        total: result.count
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/tips - nguồn dữ liệu cho section Tips nhúng trong trang Recipes.
   * Bộ lọc từ query string chỉ được thu hẹp kết quả; phạm vi bắt buộc
   * (chỉ 'published') do service dựng từ quyền người xem.
   */
  async getAll(req, res) {
    try {
      const result = await tipService.findAllForViewer(req.query, req.tipAccess);
      return res.status(200).json({
        success: true,
        data: result.rows,
        total: result.count,
        access: {
          isAuthenticated: req.tipAccess.isAuthenticated,
          canAuthor: req.tipAccess.canAuthor
        }
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/tips/categories - danh mục dùng chung với Recipes.
  async getCategories(req, res) {
    try {
      const categories = await tipService.getCategories();
      return res.status(200).json({ success: true, data: categories });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/tips/:id
  async getById(req, res) {
    try {
      const result = await tipService.findByIdForViewer(req.params.id, req.tipAccess);
      return this.respondWithDetail(res, result);
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/tips/slug/:slug
  async getBySlug(req, res) {
    try {
      const result = await tipService.findBySlugForViewer(req.params.slug, req.tipAccess);
      return this.respondWithDetail(res, result);
    } catch (error) {
      return sendError(res, error);
    }
  }

  // Định dạng response chung cho chi tiết tip (dùng bởi getById & getBySlug).
  respondWithDetail(res, result) {
    if (result.state === 'not_found') {
      return res.status(404).json({ success: false, message: 'Tip not found' });
    }
    return res.status(200).json({
      success: true,
      data: result.tip,
      canManage: result.canManage
    });
  }

  // POST /api/v1/tips - user_id luôn lấy từ phiên đăng nhập.
  async create(req, res) {
    try {
      const tip = await tipService.create(req.body, req.tipAccess);
      return res.status(201).json({ success: true, data: tip });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PUT /api/v1/tips/:id - chỉ chủ sở hữu hoặc admin.
  async update(req, res) {
    try {
      const tip = await tipService.update(req.params.id, req.body, req.tipAccess);
      return res.status(200).json({ success: true, data: tip });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // DELETE /api/v1/tips/:id - chuyển vào Thùng rác (Epic 1, Sprint B 3.2).
  // Chỉ chủ sở hữu hoặc admin. Giữ nguyên 204 như trước để client không đổi.
  async delete(req, res) {
    try {
      await tipService.delete(req.params.id, req.tipAccess);
      return res.status(204).send();
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ------------------------------------------------------------------
  // Vòng đời. Controller KHÔNG tự đổi trạng thái - service -> adapter -> engine.
  // ------------------------------------------------------------------

  // GET /api/v1/tips/trash - bài của chính mình; admin thấy tất cả.
  async getTrash(req, res) {
    try {
      const rows = await tipService.findTrash(req.tipAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/tips/:id/restore
  async restore(req, res) {
    try {
      const result = await tipService.restore(req.params.id, req.tipAccess);
      return res.status(200).json({ success: true, message: 'Tip restored.', data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // DELETE /api/v1/tips/:id/purge - xoá vĩnh viễn, không hoàn tác được.
  async purge(req, res) {
    try {
      const result = await tipService.purge(req.params.id, req.tipAccess);
      return res.status(200).json({
        success: true, message: 'Tip permanently deleted.', data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/tips/:id/timeline
  async getTimeline(req, res) {
    try {
      const rows = await tipService.getTimeline(req.params.id, req.tipAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * POST /api/v1/tips/image - tải ảnh cho tip.
   *
   * Quyền tải ảnh giống hệt quyền đăng bài (Premium / VIP / Admin), nên dùng
   * lại assertCanAuthor thay vì viết một luật riêng. Multer đã ghi tệp trước
   * khi handler này chạy, vì vậy nếu người gọi không đủ quyền thì tệp vừa ghi
   * được xoá đi - không để rác trên đĩa.
   */
  async uploadImage(req, res) {
    try {
      tipService.assertCanAuthor(req.tipAccess);

      if (!req.file) {
        return res.status(400).json({ success: false, message: 'Please select an image file.' });
      }

      return res.status(200).json({
        success: true,
        message: 'Image uploaded.',
        url: `/uploads/tips/${req.file.filename}`
      });
    } catch (error) {
      if (req.file) {
        fs.unlink(req.file.path, () => {});
      }
      return sendError(res, error);
    }
  }
}

const controller = new TipController();

// Bind để các handler dùng `this` (respondWithDetail) vẫn chạy đúng khi được
// Express gọi như hàm rời.
module.exports = {
  renderDetail: controller.renderDetail.bind(controller),
  renderCreateForm: controller.renderCreateForm.bind(controller),
  renderEditForm: controller.renderEditForm.bind(controller),
  getAllForAdmin: controller.getAllForAdmin.bind(controller),
  getCategories: controller.getCategories.bind(controller),
  getAll: controller.getAll.bind(controller),
  getById: controller.getById.bind(controller),
  getBySlug: controller.getBySlug.bind(controller),
  create: controller.create.bind(controller),
  update: controller.update.bind(controller),
  delete: controller.delete.bind(controller),
  uploadImage: controller.uploadImage.bind(controller),
  // Vòng đời (Epic 1, Sprint B Phần 3.2)
  getTrash: controller.getTrash.bind(controller),
  restore: controller.restore.bind(controller),
  purge: controller.purge.bind(controller),
  getTimeline: controller.getTimeline.bind(controller)
};
