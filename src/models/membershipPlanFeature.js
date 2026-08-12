'use strict';
const { Model } = require('sequelize');

/** Giá trị của MỘT tính năng cho MỘT gói - một ô trong Feature Matrix. */
module.exports = (sequelize, DataTypes) => {
    class MembershipPlanFeature extends Model {
        static associate(models) {
            if (models.MembershipPlan) {
                MembershipPlanFeature.belongsTo(models.MembershipPlan, {
                    foreignKey: 'plan_id', as: 'plan'
                });
            }
            if (models.MembershipFeature) {
                MembershipPlanFeature.belongsTo(models.MembershipFeature, {
                    foreignKey: 'feature_id', as: 'feature'
                });
            }
        }
    }

    MembershipPlanFeature.init({
        id: {
            type: DataTypes.CHAR(36),
            primaryKey: true,
            defaultValue: DataTypes.UUIDV4,
            allowNull: false
        },
        plan_id: { type: DataTypes.INTEGER, allowNull: false },
        feature_id: { type: DataTypes.CHAR(36), allowNull: false },
        // Lưu dạng chuỗi cho mọi kiểu: 'true'/'false', '10', hoặc chữ tự do.
        // Kiểu thật do membership_features.value_type quyết định - một chỗ duy nhất.
        value: { type: DataTypes.STRING(255), allowNull: true }
    }, {
        sequelize,
        modelName: 'MembershipPlanFeature',
        tableName: 'membership_plan_features',
        freezeTableName: true,
        timestamps: true,
        underscored: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at'
    });

    return MembershipPlanFeature;
};
