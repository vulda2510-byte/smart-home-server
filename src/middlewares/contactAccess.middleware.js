'use strict';
const contactService = require('../services/contact.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Xác định người đang xem được phép làm gì trong module Contact.
 *
 * Giống hệt attachRecipeAccess / attachTipAccess / attachContestAccess /
 * attachAnnouncementAccess / attachHallOfFameAccess / attachFeedbackAccess:
 * middleware "optional auth" - KHÔNG chặn khách chưa đăng nhập, vì khách LÀ một
 * người gửi hợp lệ ở module này. Nó chỉ gắn kết quả phân quyền vào request để
 * service tự quyết định.
 *
 * Quyền là của NGƯỜI DÙNG chứ không của module, nên nếu request đã đi qua một
 * middleware quyền khác thì dùng lại luôn kết quả đó - không tính lại và không
 * truy vấn thêm lần nào.
 */
const attachContactAccess = async (req, res, next) => {
    try {
        const existing = req.recipeAccess || req.tipAccess || req.contestAccess
            || req.announcementAccess || req.hallOfFameAccess || req.feedbackAccess;
        if (existing) {
            req.contactAccess = existing;
            res.locals.contactAccess = existing;
            return next();
        }

        // resolveAuthUser ghi nhớ kết quả trên req nên bảng users chỉ bị đọc một
        // lần cho cả request.
        const dbUser = await resolveAuthUser(req, res);
        const access = await contactService.resolveViewerAccess(dbUser);
        req.contactAccess = access;
        res.locals.contactAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền contact (attachContactAccess):', error);
        next(error);
    }
};

module.exports = { attachContactAccess };
