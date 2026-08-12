'use strict';
const recipeService = require('../services/recipe.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Quyền cho các lối đi CHUNG của Support Center (bảng số liệu, tra cứu mã phiếu).
 *
 * Giống attachFeedbackAccess / attachContactAccess: middleware "optional auth" -
 * KHÔNG chặn khách, vì việc chặn ai là của service (tra cứu mã phiếu trả 401 cho
 * khách, bảng số liệu trả 403 cho người không phải admin).
 *
 * Quyền là của NGƯỜI DÙNG chứ không của module, nên nếu request đã đi qua một
 * middleware quyền khác thì dùng lại luôn kết quả đó - không tính lại và không
 * truy vấn thêm lần nào.
 */
const attachSupportAccess = async (req, res, next) => {
    try {
        const existing = req.recipeAccess || req.tipAccess || req.contestAccess
            || req.announcementAccess || req.hallOfFameAccess
            || req.feedbackAccess || req.contactAccess;
        if (existing) {
            req.supportAccess = existing;
            res.locals.supportAccess = existing;
            return next();
        }

        // Dùng thẳng nguồn quyền chung của dự án - Feedback và Contact cũng chỉ
        // gọi lại đúng hàm này, nên ba nơi không thể lệch nhau.
        const dbUser = await resolveAuthUser(req, res);
        const access = await recipeService.resolveViewerAccess(dbUser);
        req.supportAccess = access;
        res.locals.supportAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền support center (attachSupportAccess):', error);
        next(error);
    }
};

module.exports = { attachSupportAccess };
