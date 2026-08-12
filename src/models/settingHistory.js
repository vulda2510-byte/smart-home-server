'use strict';
const { Model } = require('sequelize');

/**
 * Nen tang audit cho tung lan doi gia tri setting (Sprint 9 Part 1). Chi ghi
 * lai lich su - man hinh Audit Log day du thuoc Part 2.
 */
module.exports = (sequelize, DataTypes) => {
  class SettingHistory extends Model {
    static associate(models) {
      SettingHistory.belongsTo(models.Setting, { as: 'setting', foreignKey: 'setting_id' });
      SettingHistory.belongsTo(models.User, { as: 'changedByUser', foreignKey: 'changed_by' });
    }
  }

  SettingHistory.init({
    id: {
      type: DataTypes.CHAR(36),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
      allowNull: false
    },
    setting_id: { type: DataTypes.CHAR(36), allowNull: false },
    old_value: { type: DataTypes.TEXT, allowNull: true },
    new_value: { type: DataTypes.TEXT, allowNull: true },
    changed_by: { type: DataTypes.CHAR(36), allowNull: true },
    reason: { type: DataTypes.STRING(500), allowNull: true }
  }, {
    sequelize,
    modelName: 'SettingHistory',
    tableName: 'setting_histories',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false
  });

  return SettingHistory;
};
