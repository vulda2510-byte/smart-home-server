'use strict';
const announcementService = require('../services/announcement.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Xác định người đang xem được phép làm gì trong module Announcement.
 *
 * Giống hệt attachRecipeAccess / attachTipAccess / attachContestAccess:
 * middleware "optional auth" - KHÔNG chặn khách chưa đăng nhập, chỉ gắn kết quả
 * phân quyền vào request để service lọc dữ liệu.
 *
 * Quyền là của NGƯỜI DÙNG chứ không của module, nên nếu request đã đi qua một
 * middleware quyền khác thì dùng lại luôn kết quả đó - không tính lại và không
 * truy vấn thêm lần nào. Đây cũng là lý do module này KHÔNG có bảng phân quyền
 * riêng: nó tiêu thụ đúng access object mà ba module trước đang dùng.
 */
const attachAnnouncementAccess = async (req, res, next) => {
    try {
        const existing = req.recipeAccess || req.tipAccess || req.contestAccess;
        if (existing) {
            req.announcementAccess = existing;
            res.locals.announcementAccess = existing;
            return next();
        }

        // resolveAuthUser ghi nhớ kết quả trên req nên bảng users chỉ bị đọc
        // một lần cho cả request.
        const dbUser = await resolveAuthUser(req, res);
        const access = await announcementService.resolveViewerAccess(dbUser);
        req.announcementAccess = access;
        res.locals.announcementAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền thông báo (attachAnnouncementAccess):', error);
        next(error);
    }
};

module.exports = { attachAnnouncementAccess };
