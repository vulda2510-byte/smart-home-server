'use strict';
const { Model } = require('sequelize');

/**
 * Nhom hien thi cao nhat cua Admin Control Center (Sprint 9 Part 1).
 * Chi la cau truc phan loai - khong module nao doc gia tri cau hinh qua day.
 */
module.exports = (sequelize, DataTypes) => {
  class SettingCategory extends Model {
    static associate(models) {
      SettingCategory.hasMany(models.SettingGroup, { as: 'groups', foreignKey: 'category_id' });
    }
  }

  SettingCategory.init({
    id: {
      type: DataTypes.CHAR(36),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
      allowNull: false
    },
    key: { type: DataTypes.STRING(100), allowNull: false, unique: true },
    label: { type: DataTypes.STRING(150), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: true },
    icon: { type: DataTypes.STRING(255), allowNull: true },
    display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
  }, {
    sequelize,
    modelName: 'SettingCategory',
    tableName: 'setting_categories',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });

  return SettingCategory;
};
