'use strict';
const hallOfFameService = require('../services/hallOfFame.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Xác định người đang xem được phép làm gì trong module Hall of Fame.
 *
 * Giống hệt attachRecipeAccess / attachTipAccess / attachContestAccess /
 * attachAnnouncementAccess: middleware "optional auth" - KHÔNG chặn khách,
 * chỉ gắn kết quả phân quyền vào request để service tự lọc.
 *
 * Quyền là của NGƯỜI DÙNG chứ không của module, nên nếu request đã đi qua một
 * middleware quyền khác thì dùng lại luôn kết quả đó - không tính lại và không
 * truy vấn thêm lần nào. Đây cũng là lý do module này KHÔNG có bảng phân quyền
 * riêng: nó tiêu thụ đúng access object mà bốn module trước đang dùng.
 */
const attachHallOfFameAccess = async (req, res, next) => {
    try {
        const existing = req.recipeAccess || req.tipAccess
            || req.contestAccess || req.announcementAccess;
        if (existing) {
            req.hallOfFameAccess = existing;
            res.locals.hallOfFameAccess = existing;
            return next();
        }

        // resolveAuthUser ghi nhớ kết quả trên req nên bảng users chỉ bị đọc
        // một lần cho cả request.
        const dbUser = await resolveAuthUser(req, res);
        const access = await hallOfFameService.resolveViewerAccess(dbUser);
        req.hallOfFameAccess = access;
        res.locals.hallOfFameAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền Hall of Fame (attachHallOfFameAccess):', error);
        next(error);
    }
};

module.exports = { attachHallOfFameAccess };
