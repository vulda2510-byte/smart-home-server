'use strict';
const BaseRepository = require('./base.repository');
const { SettingHistory } = require('../models');

class SettingHistoryRepository extends BaseRepository {
    constructor() {
        super(SettingHistory);
    }

    async findBySetting(settingId, { page = 1, limit = 20 } = {}) {
        const offset = (page - 1) * limit;
        return SettingHistory.findAndCountAll({
            where: { setting_id: settingId },
            order: [['created_at', 'DESC']],
            limit,
            offset
        });
    }

    async create(data, transaction = null) {
        return SettingHistory.create(data, { transaction });
    }
}

module.exports = new SettingHistoryRepository();
