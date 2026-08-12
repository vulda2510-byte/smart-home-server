'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class TipCategory extends Model {
    static associate(models) {
      TipCategory.belongsTo(models.Tip, {
        foreignKey: 'tip_id',
        as: 'tip'
      });

      TipCategory.belongsTo(models.Category, {
        foreignKey: 'category_id',
        as: 'category'
      });
    }
  }

  TipCategory.init({
    tip_id: {
      type: DataTypes.CHAR(36),
      primaryKey: true,
      allowNull: false,
    },
    category_id: {
      type: DataTypes.CHAR(36),
      primaryKey: true,
      allowNull: false,
    }
  }, {
    sequelize,
    modelName: 'TipCategory',
    tableName: 'tip_categories',
    freezeTableName: true,
    timestamps: true,
    // Bảng nối không soft-delete: xoá tip là dọn sạch dòng nối (giống
    // recipe_categories), nên không bao giờ còn dòng mồ côi.
    paranoid: false,
    underscored: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });

  return TipCategory;
};
