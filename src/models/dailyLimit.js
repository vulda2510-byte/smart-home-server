'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class DailyLimit extends Model {
    static associate(models) {
      DailyLimit.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
    }
  }

  DailyLimit.init({
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    user_id: { type: DataTypes.UUID, allowNull: false },
    action_type: { type: DataTypes.ENUM('faq_ask', 'comment', 'contest_create'), allowNull: false },
    // Thuộc tính tên `action_date` nhưng cột thật trong bảng tên `date`.
    //
    // Trước đây model khai báo thẳng `action_date` - một cột KHÔNG tồn tại -
    // nên mọi truy vấn hạn mức đều đổ lỗi "Unknown column 'action_date'".
    // Vì middleware checkDailyLimit đang dùng tên `action_date`, ánh xạ bằng
    // `field` là cách sửa không phải đụng tới middleware lẫn cơ sở dữ liệu.
    action_date: { type: DataTypes.DATEONLY, allowNull: false, field: 'date' },
    count: { type: DataTypes.INTEGER, defaultValue: 1 }
  }, {
    sequelize,
    modelName: 'DailyLimit',
    tableName: 'daily_limits',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });

  return DailyLimit;
};