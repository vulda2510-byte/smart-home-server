'use strict';
const faqService = require('../services/faq.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Xác định người đang xem được phép làm gì trong module FAQ.
 *
 * Giống attachRuleAccess / attachFeedbackAccess / attachContactAccess:
 * middleware "optional auth" - KHÔNG chặn khách chưa đăng nhập, vì FAQ là nội
 * dung CÔNG KHAI và khách cũng được đặt câu hỏi lẫn bầu Helpful. Nó chỉ gắn kết
 * quả phân quyền vào request để service tự quyết định.
 *
 * Quyền là của NGƯỜI DÙNG chứ không của module, nên nếu request đã đi qua một
 * middleware quyền khác thì dùng lại luôn kết quả đó - không tính lại và không
 * truy vấn thêm lần nào.
 */
const attachFaqAccess = async (req, res, next) => {
    try {
        const existing = req.recipeAccess || req.tipAccess || req.contestAccess
            || req.announcementAccess || req.hallOfFameAccess
            || req.feedbackAccess || req.contactAccess || req.supportAccess
            || req.ruleAccess;
        if (existing) {
            req.faqAccess = existing;
            res.locals.faqAccess = existing;
            return next();
        }

        // resolveAuthUser ghi nhớ kết quả trên req nên bảng users chỉ bị đọc một
        // lần cho cả request.
        const dbUser = await resolveAuthUser(req, res);
        const access = await faqService.resolveViewerAccess(dbUser);
        req.faqAccess = access;
        res.locals.faqAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền FAQ (attachFaqAccess):', error);
        next(error);
    }
};

module.exports = { attachFaqAccess };
