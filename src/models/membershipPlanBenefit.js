'use strict';
const { Model } = require('sequelize');

/**
 * Quyền lợi của một gói (Sprint 10 Part 3).
 *
 * Đây là NGUỒN MỚI cho danh sách gạch đầu dòng trên thẻ gói ở trang Membership.
 * Cột JSON `membership_plans.features` cũ vẫn được giữ và dùng làm phương án
 * dự phòng khi một gói chưa khai báo quyền lợi nào - nhờ vậy không có gói nào
 * bỗng nhiên trống thẻ sau khi nâng cấp, và cũng KHÔNG có hai nơi cùng định
 * nghĩa quyền lợi cho cùng một gói (xem membershipPlan.service.mergeBenefits).
 */
module.exports = (sequelize, DataTypes) => {
    class MembershipPlanBenefit extends Model {
        static associate(models) {
            if (models.MembershipPlan) {
                MembershipPlanBenefit.belongsTo(models.MembershipPlan, {
                    foreignKey: 'plan_id', as: 'plan'
                });
            }
        }
    }

    MembershipPlanBenefit.init({
        id: {
            type: DataTypes.CHAR(36),
            primaryKey: true,
            defaultValue: DataTypes.UUIDV4,
            allowNull: false
        },
        plan_id: { type: DataTypes.INTEGER, allowNull: false },
        title: { type: DataTypes.STRING(150), allowNull: false },
        description: { type: DataTypes.STRING(500), allowNull: true },
        icon: { type: DataTypes.STRING(80), allowNull: true },
        display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        is_visible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
    }, {
        sequelize,
        modelName: 'MembershipPlanBenefit',
        tableName: 'membership_plan_benefits',
        freezeTableName: true,
        timestamps: true,
        paranoid: true,
        underscored: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at',
        deletedAt: 'deleted_at'
    });

    return MembershipPlanBenefit;
};
