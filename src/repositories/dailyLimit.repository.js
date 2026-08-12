// src/repositories/dailyLimit.repository.js
const { DailyLimit } = require('../models');

class DailyLimitRepository {
    async findForToday(userId, actionType, date) {
        return DailyLimit.findOne({
            where: {
                user_id: userId,
                action_type: actionType,
                action_date: date
            }
        });
    }

    async increment(record) {
        return record.increment('count', { by: 1 });
    }

    async create(userId, actionType, date) {
        return DailyLimit.create({
            user_id: userId,
            action_type: actionType,
            action_date: date,
            count: 1
        });
    }
}

module.exports = new DailyLimitRepository();
