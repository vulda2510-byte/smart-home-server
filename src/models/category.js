'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Category extends Model {
    static associate(models) {
      // NOTE: Keep your existing associations here
      
      Category.belongsToMany(models.Recipe, {
        through: models.RecipeCategory,
        foreignKey: 'category_id',
        otherKey: 'recipe_id',
        as: 'recipes'
      });

      // Tips dùng CHUNG bảng categories với Recipes - chỉ khác bảng nối.
      Category.belongsToMany(models.Tip, {
        through: models.TipCategory,
        foreignKey: 'category_id',
        otherKey: 'tip_id',
        as: 'tips'
      });

      // Contests cũng dùng CHUNG bảng categories - chỉ khác bảng nối.
      Category.belongsToMany(models.Contest, {
        through: models.ContestCategory,
        foreignKey: 'category_id',
        otherKey: 'contest_id',
        as: 'contests'
      });
    }
  }
  Category.init({
    id: {
      type: DataTypes.CHAR(36),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
      allowNull: false,
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    slug: {
      type: DataTypes.STRING(120),
      allowNull: false,
      unique: true,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    parent_id: {
      type: DataTypes.CHAR(36),
      allowNull: true,
    },
    display_order: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    }
  }, {
    sequelize,
    modelName: 'Category',
    tableName: 'categories',
    freezeTableName: true,
    timestamps: true,
    paranoid: true,
    underscored: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return Category;
};