'use strict';
const ruleService = require('../services/rule.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Xác định người đang xem được phép làm gì trong module Rule.
 *
 * Giống attachRecipeAccess / attachContestAccess / attachFeedbackAccess /
 * attachContactAccess: middleware "optional auth" - KHÔNG chặn khách chưa đăng
 * nhập, vì quy định là nội dung CÔNG KHAI. Nó chỉ gắn kết quả phân quyền vào
 * request để service tự quyết định (đọc thì ai cũng được, quản lý thì chỉ admin).
 *
 * Quyền là của NGƯỜI DÙNG chứ không của module, nên nếu request đã đi qua một
 * middleware quyền khác thì dùng lại luôn kết quả đó - không tính lại và không
 * truy vấn thêm lần nào.
 */
const attachRuleAccess = async (req, res, next) => {
    try {
        const existing = req.recipeAccess || req.tipAccess || req.contestAccess
            || req.announcementAccess || req.hallOfFameAccess
            || req.feedbackAccess || req.contactAccess || req.supportAccess;
        if (existing) {
            req.ruleAccess = existing;
            res.locals.ruleAccess = existing;
            return next();
        }

        // resolveAuthUser ghi nhớ kết quả trên req nên bảng users chỉ bị đọc một
        // lần cho cả request.
        const dbUser = await resolveAuthUser(req, res);
        const access = await ruleService.resolveViewerAccess(dbUser);
        req.ruleAccess = access;
        res.locals.ruleAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền rule (attachRuleAccess):', error);
        next(error);
    }
};

module.exports = { attachRuleAccess };
