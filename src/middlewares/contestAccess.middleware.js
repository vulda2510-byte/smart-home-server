// src/middlewares/contestAccess.middleware.js
'use strict';
const contestService = require('../services/contest.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Xác định người đang xem được phép làm gì trong module Contests.
 *
 * Giống hệt attachRecipeAccess / attachTipAccess: middleware "optional auth" -
 * KHÔNG chặn khách chưa đăng nhập, chỉ gắn kết quả phân quyền vào request.
 *
 * Quyền là của NGƯỜI DÙNG chứ không của module, nên nếu request đã đi qua một
 * middleware quyền khác thì dùng lại luôn kết quả đó - không tính lại và không
 * truy vấn thêm lần nào.
 */
const attachContestAccess = async (req, res, next) => {
    try {
        const existing = req.recipeAccess || req.tipAccess;
        if (existing) {
            req.contestAccess = existing;
            res.locals.contestAccess = existing;
            return next();
        }

        // resolveAuthUser ghi nhớ kết quả trên req nên bảng users chỉ bị đọc
        // một lần cho cả request.
        const dbUser = await resolveAuthUser(req, res);
        const access = await contestService.resolveViewerAccess(dbUser);
        req.contestAccess = access;
        res.locals.contestAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền xem contest (attachContestAccess):', error);
        next(error);
    }
};

module.exports = { attachContestAccess };
