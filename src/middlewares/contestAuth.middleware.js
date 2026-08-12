const dailyLimitService = require('../services/dailyLimit.service');

/**
 * Middleware 1: Chặn Guest xem các trang chi tiết, Rules, FAQ
 */
const requireContestAccess = (req, res, next) => {
    const user = res.locals.user;
    if (!user) {
        // Nếu là Guest -> Chuyển hướng về trang login hoặc báo lỗi tùy giao diện
        return res.redirect('/login');
    }
    next();
};

/**
 * Middleware 2: Kiểm tra giới hạn hành động trong ngày (Rate Limiting theo Role)
 * @param {String} actionType - 'faq_ask', 'comment', hoặc 'contest_create'
 */
const checkDailyLimit = (actionType) => {
    return async (req, res, next) => {
        try {
            const user = res.locals.user;
            if (!user) {
                return res.status(401).json({ success: false, message: 'Bạn cần đăng nhập để thực hiện thao tác này.' });
            }

            // Quy tắc hạn mức, hạn mức tối đa và truy vấn CSDL đều thuộc về
            // dailyLimitService - middleware chỉ xác thực và gọi service.
            const result = await dailyLimitService.checkLimit(user, actionType);

            // Gắn thông tin record vào req để Controller dùng tăng count sau khi thành công
            req.dailyLimitRecord = result.record;
            req.todayDate = result.todayDate;

            next();
        } catch (error) {
            if (error.status) {
                return res.status(error.status).json({ success: false, message: error.message });
            }
            console.error('Lỗi kiểm tra Daily Limit:', error);
            next(error);
        }
    };
};

module.exports = {
    requireContestAccess,
    checkDailyLimit
};
