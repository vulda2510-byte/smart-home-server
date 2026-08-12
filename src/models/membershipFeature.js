'use strict';
const { Model } = require('sequelize');

/**
 * Danh mục tính năng dùng cho Feature Matrix (Sprint 10 Part 3).
 *
 * Toàn bộ chữ nghĩa của ma trận (nhóm, nhãn, kiểu giá trị) nằm trong BẢNG này
 * chứ không nằm trong code hay view - thêm một tính năng mới là thêm một dòng
 * dữ liệu, không phải sửa mã nguồn.
 */
module.exports = (sequelize, DataTypes) => {
    class MembershipFeature extends Model {
        static associate(models) {
            if (models.MembershipPlanFeature) {
                MembershipFeature.hasMany(models.MembershipPlanFeature, {
                    foreignKey: 'feature_id', as: 'planValues'
                });
            }
        }
    }

    MembershipFeature.VALUE_TYPES = ['boolean', 'number', 'text'];

    MembershipFeature.init({
        id: {
            type: DataTypes.CHAR(36),
            primaryKey: true,
            defaultValue: DataTypes.UUIDV4,
            allowNull: false
        },
        group_key: { type: DataTypes.STRING(60), allowNull: false },
        feature_key: { type: DataTypes.STRING(80), allowNull: false },
        label: { type: DataTypes.STRING(150), allowNull: false },
        description: { type: DataTypes.STRING(255), allowNull: true },
        value_type: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'boolean' },
        display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
    }, {
        sequelize,
        modelName: 'MembershipFeature',
        tableName: 'membership_features',
        freezeTableName: true,
        timestamps: true,
        paranoid: true,
        underscored: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at',
        deletedAt: 'deleted_at'
    });

    return MembershipFeature;
};
