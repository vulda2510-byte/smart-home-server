'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class ContestCategory extends Model {
    static associate(models) {
      ContestCategory.belongsTo(models.Contest, {
        foreignKey: 'contest_id',
        as: 'contest'
      });

      ContestCategory.belongsTo(models.Category, {
        foreignKey: 'category_id',
        as: 'category'
      });
    }
  }

  ContestCategory.init({
    contest_id: {
      type: DataTypes.STRING(100),
      primaryKey: true,
      allowNull: false,
    },
    category_id: {
      type: DataTypes.STRING(100),
      primaryKey: true,
      allowNull: false,
    }
  }, {
    sequelize,
    modelName: 'ContestCategory',
    tableName: 'contest_categories',
    freezeTableName: true,
    timestamps: true,
    // Bảng nối không soft-delete: xoá contest là dọn sạch dòng nối (giống
    // recipe_categories / tip_categories), nên không còn dòng mồ côi.
    paranoid: false,
    underscored: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });

  return ContestCategory;
};
