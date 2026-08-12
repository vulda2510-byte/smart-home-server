// src/routes/v1/recipe.routes.js
const express = require('express');
const recipeController = require('../../controllers/recipe.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachRecipeAccess } = require('../../middlewares/recipeAccess.middleware');
const {
  createRecipe,
  updateRecipe,
  listRecipes,
  recipeIdParam,
  handleValidation
} = require('../../validators/recipe.validator');

const router = express.Router();

// Mọi route trong module này đều cần biết người gọi được xem gì.
// attachRecipeAccess KHÔNG chặn khách - nó chỉ tính quyền để service lọc dữ liệu.
router.use(attachRecipeAccess);

// --- Ghi dữ liệu (bắt buộc đăng nhập) ---
// Đặt trước '/:id' để không bị route động nuốt mất.
router.post('/', requireAuthApi, createRecipe, handleValidation, recipeController.create);

// --- Lưu / bỏ lưu công thức ---
router.get('/:id/save', requireAuthApi, recipeIdParam, handleValidation, recipeController.getSaveStatus);
router.post('/:id/save', requireAuthApi, recipeIdParam, handleValidation, recipeController.saveRecipe);
router.delete('/:id/save', requireAuthApi, recipeIdParam, handleValidation, recipeController.unsaveRecipe);

// --- Đọc dữ liệu công khai (đã lọc theo quyền ở service) ---
router.get('/', listRecipes, handleValidation, recipeController.getAll);

// Các route tĩnh phải đứng TRƯỚC '/:id' để không bị route động khớp trước.
router.get('/categories', recipeController.getCategories);
// Danh sách đầy đủ cho Admin Dashboard (service tự chặn nếu không phải admin).
router.get('/admin', requireAuthApi, listRecipes, handleValidation, recipeController.getAllForAdmin);

// '/slug/:slug' PHẢI đứng trước '/:id', nếu không '/:id' sẽ khớp trước với
// id = 'slug' và route tra cứu theo slug không bao giờ chạy.
// Thùng rác: 'trash' là đoạn TĨNH nên phải đứng trước '/:id', nếu không nó sẽ
// bị bắt như một id (Epic 1, Sprint B Phần 3.3).
router.get('/trash', requireAuthApi, recipeController.getTrash);

router.get('/slug/:slug', recipeController.getBySlug);
router.get('/:id', recipeIdParam, handleValidation, recipeController.getById);

// --- Sửa / xoá: service kiểm tra quyền sở hữu (chủ bài hoặc admin) ---
router.put('/:id', requireAuthApi, recipeIdParam, updateRecipe, handleValidation, recipeController.update);
router.delete('/:id', requireAuthApi, recipeIdParam, handleValidation, recipeController.delete);

// --- Vòng đời (Epic 1, Sprint B Phần 3.3) ---
// Khác số đoạn với '/:id' nên không che nhau. '/:id/purge' cũng không đụng
// '/:id/save' vì khác đoạn cuối.
router.patch('/:id/restore', requireAuthApi, recipeIdParam, handleValidation,
  recipeController.restore);
router.delete('/:id/purge', requireAuthApi, recipeIdParam, handleValidation,
  recipeController.purge);
// Đường chính thức của lịch sử vòng đời là '/:id/lifecycle' - trùng tên với
// bảy module còn lại (Epic 1, Sprint C Phần 2, Nhiệm vụ 6). '/:id/timeline' là
// tên cũ, GIỮ NGUYÊN làm bí danh và trỏ vào CÙNG một handler: không có nhánh
// logic thứ hai, nên hai đường không thể lệch nhau.
router.get('/:id/lifecycle', requireAuthApi, recipeIdParam, handleValidation,
  recipeController.getTimeline);
router.get('/:id/timeline', requireAuthApi, recipeIdParam, handleValidation,
  recipeController.getTimeline);

module.exports = router;
