// src/middlewares/tipAccess.middleware.js
'use strict';
const tipService = require('../services/tip.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Xác định người đang xem được phép làm gì trong module Tips.
 *
 * Giống hệt attachRecipeAccess: đây là middleware "optional auth" - KHÔNG chặn
 * khách chưa đăng nhập, chỉ gắn kết quả phân quyền vào request.
 *
 * Quyền là của NGƯỜI DÙNG chứ không của module, nên nếu request đã đi qua
 * attachRecipeAccess (ví dụ trang /recipes có nhúng section Tips) thì dùng lại
 * luôn kết quả đó - không tính lại và cũng không truy vấn thêm lần nào.
 */
const attachTipAccess = async (req, res, next) => {
    try {
        if (req.recipeAccess) {
            req.tipAccess = req.recipeAccess;
            res.locals.tipAccess = req.tipAccess;
            return next();
        }

        // resolveAuthUser ghi nhớ kết quả trên req nên bảng users chỉ bị đọc
        // một lần cho cả request, kể cả khi có nhiều middleware cùng cần.
        const dbUser = await resolveAuthUser(req, res);
        const access = await tipService.resolveViewerAccess(dbUser);
        req.tipAccess = access;
        res.locals.tipAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền xem tip (attachTipAccess):', error);
        next(error);
    }
};

module.exports = { attachTipAccess };
