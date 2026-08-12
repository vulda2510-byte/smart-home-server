'use strict';
const { Op } = require('sequelize');
const BaseRepository = require('./base.repository');
const { Setting, SettingGroup, SettingCategory } = require('../models');

class SettingRepository extends BaseRepository {
    constructor() {
        super(Setting);
    }

    async findByKey(key) {
        return Setting.findOne({ where: { key } });
    }

    // priority la khoa sap xep DUY NHAT cho Setting (Sprint 9 Part 2) - khong
    // con dua vao display_order/id nua.
    async findByGroup(groupId) {
        return Setting.findAll({ where: { group_id: groupId }, order: [['priority', 'ASC']] });
    }

    /**
     * Danh sach co phan trang cho man Control Center. `category`/`group` loc
     * theo key (khong phai id) de controller/service khong can tra id truoc.
     * `scope` loc truc tiep tren settings (Sprint 9 Part 2).
     */
    async search({ category, group, search, scope, page = 1, limit = 20 } = {}) {
        const groupWhere = group ? { key: group } : undefined;
        const categoryWhere = category ? { key: category } : undefined;

        const where = {};
        if (search) {
            where[Op.or] = [
                { key: { [Op.like]: `%${search}%` } },
                { label: { [Op.like]: `%${search}%` } }
            ];
        }
        if (scope) {
            where.scope = scope;
        }

        const offset = (page - 1) * limit;

        return Setting.findAndCountAll({
            where,
            include: [{
                model: SettingGroup,
                as: 'group',
                required: true,
                where: groupWhere,
                include: [{
                    model: SettingCategory,
                    as: 'category',
                    required: true,
                    where: categoryWhere
                }]
            }],
            order: [['priority', 'ASC'], ['label', 'ASC']],
            limit,
            offset,
            distinct: true
        });
    }
}

module.exports = new SettingRepository();
