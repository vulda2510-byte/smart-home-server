'use strict';
const membershipService = require('../services/membership.service');
const { resolveAuthUser } = require('./auth.middleware');

/**
 * Xác định người đang gọi có phải admin không, cho toàn bộ Membership Admin
 * Center (Sprint 10 Part 1). Cùng khuôn attachRuleAccess/attachFaqAccess: dùng
 * lại kết quả phân quyền đã có trên request nếu một middleware khác đã tính
 * rồi, không truy vấn bảng users thêm lần nào.
 */
const attachMembershipAdminAccess = async (req, res, next) => {
    try {
        const existing = req.recipeAccess || req.tipAccess || req.contestAccess
            || req.announcementAccess || req.hallOfFameAccess || req.feedbackAccess
            || req.contactAccess || req.supportAccess || req.ruleAccess || req.faqAccess;
        if (existing) {
            req.membershipAdminAccess = existing;
            res.locals.membershipAdminAccess = existing;
            return next();
        }

        const dbUser = await resolveAuthUser(req, res);
        const access = await membershipService.resolveViewerAccess(dbUser);
        req.membershipAdminAccess = access;
        res.locals.membershipAdminAccess = access;
        next();
    } catch (error) {
        console.error('Lỗi xác định quyền membership admin (attachMembershipAdminAccess):', error);
        next(error);
    }
};

module.exports = { attachMembershipAdminAccess };
