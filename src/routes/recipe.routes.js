// src/routes/recipe.routes.js
// Route cho các TRANG (render EJS) của module Recipes.
// API JSON nằm ở routes/v1/recipe.routes.js.
//
// Trước đây các route này được viết thẳng trong app.js và chỉ res.render() nên
// không có bước kiểm tra quyền nào ở server. Giờ chúng đi qua controller giống
// membership/profile để giữ đúng mô hình MVC.
const express = require('express');
const recipeController = require('../controllers/recipe.controller');
const { attachRecipeAccess } = require('../middlewares/recipeAccess.middleware');
const { requireAuth } = require('../middlewares/auth.middleware');

const router = express.Router();

router.get('/recipes', attachRecipeAccess, recipeController.renderList);

// Form Tạo phải đứng TRƯỚC '/recipes/:id', nếu không '/recipes/new' sẽ bị hiểu
// là xem chi tiết công thức có id = 'new'.
router.get('/recipes/new', requireAuth, attachRecipeAccess, recipeController.renderCreateForm);
router.get('/recipes/:id/edit', requireAuth, attachRecipeAccess, recipeController.renderEditForm);

// /admin/recipes đã chuyển sang routes/admin.routes.js để mọi trang quản trị
// nằm chung một khu và dùng chung layout Profile.

// '/recipes/detail/:id' phải khai báo trước '/recipes/:id', nếu không route
// động sẽ khớp trước với id = 'detail'.
router.get('/recipes/detail/:id', attachRecipeAccess, recipeController.renderDetail);
router.get('/recipes/:id', attachRecipeAccess, recipeController.renderDetail);

module.exports = router;
