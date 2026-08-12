'use strict';
const { Model } = require('sequelize');

/**
 * Lịch sử chỉnh sửa gói (Sprint 10 Part 3).
 *
 * DÙNG LẠI ĐÚNG KHUÔN của setting_histories (Sprint 9 Part 1): mỗi dòng là một
 * trường thay đổi, kèm giá trị cũ/mới, ai đổi, khi nào, vì sao. Không dựng một
 * kiến trúc nhật ký thứ hai - chỉ áp dụng kiến trúc sẵn có cho một thực thể khác.
 */
module.exports = (sequelize, DataTypes) => {
    class MembershipPlanHistory extends Model {
        static associate(models) {
            if (models.MembershipPlan) {
                MembershipPlanHistory.belongsTo(models.MembershipPlan, {
                    foreignKey: 'plan_id', as: 'plan'
                });
            }
            if (models.User) {
                MembershipPlanHistory.belongsTo(models.User, {
                    foreignKey: 'changed_by', as: 'changedByUser'
                });
            }
        }
    }

    MembershipPlanHistory.init({
        id: {
            type: DataTypes.CHAR(36),
            primaryKey: true,
            defaultValue: DataTypes.UUIDV4,
            allowNull: false
        },
        plan_id: { type: DataTypes.INTEGER, allowNull: false },
        field: { type: DataTypes.STRING(100), allowNull: false },
        old_value: { type: DataTypes.TEXT, allowNull: true },
        new_value: { type: DataTypes.TEXT, allowNull: true },
        // CHAR(100) - khớp ĐÚNG kiểu thật của users.id (id có tiền tố vai trò,
        // dài 40 ký tự). Khai CHAR(36) khiến mọi lần ghi lịch sử kèm id quản
        // trị viên thật chết với ER_DATA_TOO_LONG; xem migration
        // 20260820000002-fix-plan-history-changed-by-width.
        changed_by: { type: DataTypes.CHAR(100), allowNull: true },
        reason: { type: DataTypes.STRING(500), allowNull: true }
    }, {
        sequelize,
        modelName: 'MembershipPlanHistory',
        tableName: 'membership_plan_histories',
        freezeTableName: true,
        timestamps: true,
        underscored: true,
        createdAt: 'created_at',
        updatedAt: false
    });

    return MembershipPlanHistory;
};
