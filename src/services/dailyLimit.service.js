'use strict';
const dailyLimitRepository = require('../repositories/dailyLimit.repository');
const settingService = require('./setting.service');

function httpError(message, status) {
    const error = new Error(message);
    error.status = status;
    return error;
}

// Fallback dùng khi Control Center chưa có setting `contest.daily_limits` -
// giữ đúng giá trị từng ghi cứng trong contestAuth.middleware.js trước đây,
// để hành vi không đổi nếu setting vắng mặt.
const DEFAULT_LIMITS = {
    faq_ask: { free: 3, premium: 20, vip: 9999 },
    comment: { free: 5, premium: 50, vip: 9999 },
    contest_create: { free: 0, premium: 1, vip: 3 }
};

module.exports = {
    /**
     * Kiểm tra hạn mức hành động trong ngày cho một user.
     * @param {Object} user - res.locals.user (cần user.id, user.role)
     * @param {String} actionType - 'faq_ask' | 'comment' | 'contest_create'
     * @returns {Promise<{exempt: boolean, todayDate?: string, record?: Object}>}
     */
    async checkLimit(user, actionType) {
        const role = user.role || 'free';

        // Admin được miễn hạn mức.
        if (role === 'admin') {
            return { exempt: true };
        }

        const limits = (await settingService.getJSON('contest.daily_limits')) || DEFAULT_LIMITS;
        const maxAllowed = limits[actionType]?.[role] ?? 0;

        if (maxAllowed === 0) {
            throw httpError(
                `Tài khoản hạng ${role.toUpperCase()} không có quyền thực hiện hành động này. Hãy nâng cấp tài khoản!`,
                403
            );
        }

        const todayDate = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
        const record = await dailyLimitRepository.findForToday(user.id, actionType, todayDate);
        const currentCount = record ? record.count : 0;

        if (currentCount >= maxAllowed) {
            throw httpError(
                `Bạn đã đạt giới hạn tối đa (${maxAllowed} lần/ngày) cho hành động này. Hãy quay lại vào ngày mai!`,
                429
            );
        }

        return { exempt: false, todayDate, record };
    },

    /**
     * Tăng số đếm lượt sử dụng sau khi hành động đã thực hiện thành công.
     * KHÔNG có todayDate nghĩa là checkLimit đã MIỄN hạn mức cho người này
     * (admin) - không có bộ đếm nào để tăng, thoát sớm.
     */
    async increment(userId, actionType, todayDate, existingRecord) {
        if (!todayDate && !existingRecord) return;

        if (existingRecord) {
            await dailyLimitRepository.increment(existingRecord);
        } else {
            await dailyLimitRepository.create(userId, actionType, todayDate);
        }
    }
};
