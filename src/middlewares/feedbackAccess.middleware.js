'use strict';
const feedbackService = require('../services/feedback.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Xác định người đang xem được phép làm gì trong module Feedback.
 *
 * Giống hệt attachRecipeAccess / attachTipAccess / attachContestAccess /
 * attachAnnouncementAccess / attachHallOfFameAccess: middleware "optional auth"
 * - KHÔNG chặn khách chưa đăng nhập, vì khách LÀ một người gửi hợp lệ ở module
 * này. Nó chỉ gắn kết quả phân quyền vào request để service tự quyết định.
 *
 * Quyền là của NGƯỜI DÙNG chứ không của module, nên nếu request đã đi qua một
 * middleware quyền khác thì dùng lại luôn kết quả đó - không tính lại và không
 * truy vấn thêm lần nào.
 */
const attachFeedbackAccess = async (req, res, next) => {
    try {
        const existing = req.recipeAccess || req.tipAccess || req.contestAccess
            || req.announcementAccess || req.hallOfFameAccess;
        if (existing) {
            req.feedbackAccess = existing;
            res.locals.feedbackAccess = existing;
            return next();
        }

        // resolveAuthUser ghi nhớ kết quả trên req nên bảng users chỉ bị đọc
        // một lần cho cả request.
        const dbUser = await resolveAuthUser(req, res);
        const access = await feedbackService.resolveViewerAccess(dbUser);
        req.feedbackAccess = access;
        res.locals.feedbackAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền feedback (attachFeedbackAccess):', error);
        next(error);
    }
};

module.exports = { attachFeedbackAccess };
