'use strict';
const BaseRepository = require('./base.repository');
const { SettingCategory } = require('../models');

class SettingCategoryRepository extends BaseRepository {
    constructor() {
        super(SettingCategory);
    }

    async findAllOrdered() {
        return SettingCategory.findAll({ order: [['display_order', 'ASC'], ['label', 'ASC']] });
    }
}

module.exports = new SettingCategoryRepository();
