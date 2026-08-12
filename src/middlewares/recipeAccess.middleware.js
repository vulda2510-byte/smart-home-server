// src/middlewares/recipeAccess.middleware.js
'use strict';
const recipeService = require('../services/recipe.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Xác định người đang xem được phép thấy những gì trong module Recipes.
 *
 * Đây là middleware "optional auth": KHÔNG chặn khách chưa đăng nhập, chỉ gắn
 * kết quả phân quyền vào request để controller/service dùng. Nhờ vậy trang
 * /recipes vẫn mở cho khách nhưng dữ liệu trả về đã được lọc sẵn ở server.
 *
 * Cấp thành viên lấy từ membershipService.resolveMembership() thông qua
 * recipeService.resolveViewerAccess() - không có hệ thống phân quyền thứ hai.
 */
const attachRecipeAccess = async (req, res, next) => {
    try {
        // User được đọc từ DB một lần duy nhất cho cả request (resolveAuthUser
        // ghi nhớ kết quả), rồi truyền thẳng xuống service - service không tự
        // truy vấn lại bảng users nữa.
        const dbUser = await resolveAuthUser(req, res);
        const access = await recipeService.resolveViewerAccess(dbUser);
        req.recipeAccess = access;
        res.locals.recipeAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền xem recipe (attachRecipeAccess):', error);
        next(error);
    }
};

module.exports = { attachRecipeAccess };
