'use strict';
const { Model } = require('sequelize');

/**
 * Nhom con trong mot Setting Category. Sprint 9 Part 1: moi Category dung
 * mot Group mac dinh - cac Group rieng theo module se den o Part 2.
 */
module.exports = (sequelize, DataTypes) => {
  class SettingGroup extends Model {
    static associate(models) {
      SettingGroup.belongsTo(models.SettingCategory, { as: 'category', foreignKey: 'category_id' });
      SettingGroup.hasMany(models.Setting, { as: 'settings', foreignKey: 'group_id' });
    }
  }

  SettingGroup.init({
    id: {
      type: DataTypes.CHAR(36),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
      allowNull: false
    },
    category_id: { type: DataTypes.CHAR(36), allowNull: false },
    key: { type: DataTypes.STRING(100), allowNull: false },
    label: { type: DataTypes.STRING(150), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: true },
    display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
  }, {
    sequelize,
    modelName: 'SettingGroup',
    tableName: 'setting_groups',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });

  return SettingGroup;
};
