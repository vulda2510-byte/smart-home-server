'use strict';
const recipeService = require('../services/recipe.service');
const profileService = require('../services/profile.service');
const { stripInternalLifecycleFields } = require('../utils/lifecycleFields');

// Chuyển lỗi có err.status thành response JSON tương ứng; lỗi không rõ -> 500.
// Trang từ chối truy cập kèm lời mời nâng cấp, dùng chung cho các form bị chặn.
function renderUpgradeRequired(res, message) {
  return res.status(403).render('error', {
    title: 'Members Only - James Thew',
    message: message || 'Bạn cần nâng cấp gói tài khoản để sử dụng tính năng này.'
  });
}

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('recipe.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback
  });
}

class RecipeController {
  // ==================================================================
  // A. TRANG WEB (EJS)
  // ==================================================================

  /**
   * GET /recipes - thư viện công thức.
   * Danh mục và danh sách độ khó đều đọc từ DB / model, không ghi cứng trong view.
   */
  async renderList(req, res, next) {
    try {
      const [categories, tierOptions] = await Promise.all([
        recipeService.getCategories(),
        recipeService.getTierOptions()
      ]);
      res.render('recipes/recipes', {
        title: 'Recipes - James Thew',
        categories,
        difficultyOptions: recipeService.difficultyOptions,
        tierOptions,
        access: req.recipeAccess
      });
    } catch (error) {
      console.error('recipe.controller.renderList error:', error);
      next(error);
    }
  }

  /**
   * GET /recipes/detail/:id - trang chi tiết.
   *
   * Chốt chặn phía server: bản nháp trả 404, bài premium với người chưa đủ
   * quyền thì render đúng trang cũ nhưng ở trạng thái khoá (locked) - client
   * không bao giờ nhận được nguyên liệu hay các bước nấu.
   */
  async renderDetail(req, res, next) {
    try {
      const access = req.recipeAccess;
      const result = await recipeService.findByIdForViewer(req.params.id, access);

      if (result.state === 'not_found') {
        return res.status(404).render('error', {
          title: 'Recipe Not Found - James Thew',
          message: 'Công thức bạn tìm không tồn tại hoặc chưa được xuất bản.'
        });
      }

      if (result.state === 'locked') {
        return res.status(403).render('recipes/recipe-detail', {
          title: `${result.teaser.title} - James Thew`,
          recipeId: req.params.id,
          locked: true,
          teaser: result.teaser,
          access
        });
      }

      return res.render('recipes/recipe-detail', {
        title: `${result.recipe.title} - James Thew`,
        recipeId: req.params.id,
        locked: false,
        teaser: null,
        access
      });
    } catch (error) {
      console.error('recipe.controller.renderDetail error:', error);
      next(error);
    }
  }

  /**
   * GET /recipes/new - form Tạo công thức.
   * Danh mục và độ khó đọc từ DB/model nên form không ghi cứng lựa chọn nào.
   */
  async renderCreateForm(req, res, next) {
    try {
      // Chốt chặn server-side: Free Member không được mở form tạo bài.
      recipeService.assertCanAuthor(req.recipeAccess);

      const [categories, tierOptions] = await Promise.all([
        recipeService.getCategories(),
        recipeService.getTierOptions()
      ]);

      res.render('recipes/recipe-form', {
        title: 'Create Recipe - James Thew',
        mode: 'create',
        recipe: null,
        categories,
        selectedCategoryIds: [],
        difficultyOptions: recipeService.difficultyOptions,
        statusOptions: recipeService.statusOptions,
        tierOptions,
        access: req.recipeAccess
      });
    } catch (error) {
      if (error.status === 403) return renderUpgradeRequired(res, error.message);
      console.error('recipe.controller.renderCreateForm error:', error);
      next(error);
    }
  }

  /**
   * GET /recipes/:id/edit - form Sửa.
   * getEditableRecipe ném 403/404 nếu người gọi không phải chủ bài hoặc admin,
   * nên không cần lặp lại logic quyền ở đây.
   */
  async renderEditForm(req, res, next) {
    try {
      const [recipe, categories, tierOptions] = await Promise.all([
        recipeService.getEditableRecipe(req.params.id, req.recipeAccess),
        recipeService.getCategories(),
        recipeService.getTierOptions()
      ]);

      res.render('recipes/recipe-form', {
        title: `Edit ${recipe.title} - James Thew`,
        mode: 'edit',
        recipe: stripInternalLifecycleFields(recipe.toJSON()),
        categories,
        selectedCategoryIds: (recipe.categories || []).map(c => c.id),
        difficultyOptions: recipeService.difficultyOptions,
        statusOptions: recipeService.statusOptions,
        tierOptions,
        access: req.recipeAccess
      });
    } catch (error) {
      if (error.status === 404) {
        return res.status(404).render('error', {
          title: 'Recipe Not Found - James Thew',
          message: 'Công thức bạn muốn sửa không tồn tại.'
        });
      }
      if (error.status === 403) return renderUpgradeRequired(res, error.message);
      if (error.status === 401) return res.redirect('/login');
      console.error('recipe.controller.renderEditForm error:', error);
      next(error);
    }
  }

  // Trang /admin/recipes do admin.controller render (dùng chung layout Profile).
  // Controller này chỉ còn lo phần công khai + API.

  // ==================================================================
  // B. API (JSON)
  // ==================================================================

  /**
   * GET /api/v1/recipes/admin - danh sách đầy đủ cho Admin Dashboard.
   * Khai báo trước '/:id' ở route để không bị route động nuốt mất.
   */
  async getAllForAdmin(req, res) {
    try {
      const result = await recipeService.findAllForAdmin(req.query, req.recipeAccess);
      return res.status(200).json({
        success: true,
        data: result.rows,
        total: result.count
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/recipes/categories - nguồn dữ liệu cho các bộ lọc / form.
  async getCategories(req, res) {
    try {
      const categories = await recipeService.getCategories();
      return res.status(200).json({ success: true, data: categories });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/recipes
   * Bộ lọc từ query string chỉ được phép thu hẹp kết quả. Phạm vi bắt buộc
   * (published, free/premium) do service dựng từ quyền người xem.
   */
  async getAll(req, res) {
    try {
      const result = await recipeService.findAllForViewer(req.query, req.recipeAccess);
      return res.status(200).json({
        success: true,
        data: result.rows,
        total: result.count,
        access: {
          isAuthenticated: req.recipeAccess.isAuthenticated,
          canViewPremium: req.recipeAccess.canViewPremium
        }
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/recipes/:id
  async getById(req, res) {
    try {
      const result = await recipeService.findByIdForViewer(req.params.id, req.recipeAccess);
      return this.respondWithDetail(res, result);
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/recipes/slug/:slug
  async getBySlug(req, res) {
    try {
      const result = await recipeService.findBySlugForViewer(req.params.slug, req.recipeAccess);
      return this.respondWithDetail(res, result);
    } catch (error) {
      return sendError(res, error);
    }
  }

  // Định dạng response chung cho chi tiết recipe (dùng bởi getById & getBySlug).
  respondWithDetail(res, result) {
    if (result.state === 'not_found') {
      return res.status(404).json({ success: false, message: 'Recipe not found' });
    }

    // 403 + locked: client hiển thị ổ khoá và lời mời nâng cấp, KHÔNG có nội dung.
    if (result.state === 'locked') {
      return res.status(403).json({
        success: false,
        locked: true,
        upgradeRequired: true,
        message: 'This recipe is available to members only.',
        data: result.teaser
      });
    }

    return res.status(200).json({ success: true, locked: false, data: result.recipe });
  }

  // POST /api/v1/recipes - user_id luôn lấy từ phiên đăng nhập.
  async create(req, res) {
    try {
      const recipe = await recipeService.create(req.body, req.recipeAccess);
      return res.status(201).json({ success: true, data: recipe });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PUT /api/v1/recipes/:id - chỉ chủ sở hữu hoặc admin.
  async update(req, res) {
    try {
      const recipe = await recipeService.update(req.params.id, req.body, req.recipeAccess);
      return res.status(200).json({ success: true, data: recipe });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // DELETE /api/v1/recipes/:id - chỉ chủ sở hữu hoặc admin.
  async delete(req, res) {
    try {
      await recipeService.delete(req.params.id, req.recipeAccess);
      return res.status(204).send();
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ------------------------------------------------------------------
  // Vòng đời (Epic 1, Sprint B Phần 3.3).
  // Controller KHÔNG bao giờ tự ghi trạng thái - service -> adapter -> engine.
  // ------------------------------------------------------------------

  // GET /api/v1/recipes/trash - công thức của chính mình; admin thấy tất cả.
  async getTrash(req, res) {
    try {
      const rows = await recipeService.findTrash(req.recipeAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/recipes/:id/restore
  async restore(req, res) {
    try {
      const result = await recipeService.restore(req.params.id, req.recipeAccess);
      return res.status(200).json({ success: true, message: 'Recipe restored.', data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // DELETE /api/v1/recipes/:id/purge - xoá vĩnh viễn, không hoàn tác được.
  async purge(req, res) {
    try {
      const result = await recipeService.purge(req.params.id, req.recipeAccess);
      return res.status(200).json({
        success: true, message: 'Recipe permanently deleted.', data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/recipes/:id/timeline
  async getTimeline(req, res) {
    try {
      const rows = await recipeService.getTimeline(req.params.id, req.recipeAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // C. LƯU / BỎ LƯU (tái sử dụng profileService, không viết lại logic)
  // ==================================================================

  async getSaveStatus(req, res) {
    try {
      const saved = await profileService.isRecipeSaved(req.recipeAccess.userId, req.params.id);
      return res.status(200).json({ success: true, saved });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async saveRecipe(req, res) {
    try {
      // Chỉ cho lưu recipe mà người dùng thực sự được xem.
      await recipeService.findSavableRecipe(req.params.id, req.recipeAccess);
      const result = await profileService.toggleSaveRecipe(
        req.recipeAccess.userId,
        req.params.id,
        'save'
      );
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async unsaveRecipe(req, res) {
    try {
      const result = await profileService.toggleSaveRecipe(
        req.recipeAccess.userId,
        req.params.id,
        'unsave'
      );
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }
}

const controller = new RecipeController();

// Bind để các handler dùng `this` (respondWithDetail) vẫn chạy đúng khi được
// Express gọi như hàm rời.
module.exports = {
  renderList: controller.renderList.bind(controller),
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
  getSaveStatus: controller.getSaveStatus.bind(controller),
  saveRecipe: controller.saveRecipe.bind(controller),
  unsaveRecipe: controller.unsaveRecipe.bind(controller),
  // Vòng đời (Epic 1, Sprint B Phần 3.3)
  getTrash: controller.getTrash.bind(controller),
  restore: controller.restore.bind(controller),
  purge: controller.purge.bind(controller),
  getTimeline: controller.getTimeline.bind(controller)
};
