'use strict';
const BaseRepository = require('./base.repository');
const { SettingGroup } = require('../models');

class SettingGroupRepository extends BaseRepository {
    constructor() {
        super(SettingGroup);
    }

    async findByCategory(categoryId) {
        return SettingGroup.findAll({
            where: { category_id: categoryId },
            order: [['display_order', 'ASC'], ['label', 'ASC']]
        });
    }
}

module.exports = new SettingGroupRepository();
