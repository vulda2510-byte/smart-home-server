'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Recipe extends Model {
    static associate(models) {
      Recipe.hasMany(models.SavedRecipe, { foreignKey: 'recipe_id', as: 'savedBy' });
      Recipe.hasMany(models.Like, { foreignKey: 'target_id', constraints: false, scope: { target_type: 'recipe' }, as: 'likes' });
      Recipe.belongsTo(models.User, {
        foreignKey: 'user_id',
        as: 'author'
      });

      Recipe.belongsToMany(models.Category, {
        through: models.RecipeCategory,
        foreignKey: 'recipe_id',
        otherKey: 'category_id',
        as: 'categories' // Đã chuyển thành số nhiều (categories)
      });

      Recipe.belongsToMany(models.Ingredient, {
        through: models.RecipeIngredient,
        foreignKey: 'recipe_id',
        otherKey: 'ingredient_id',
        as: 'ingredients'
      });

      Recipe.belongsToMany(models.Tag, {
        through: models.RecipeTag,
        foreignKey: 'recipe_id',
        otherKey: 'tag_id',
        as: 'tags'
      });

      Recipe.hasMany(models.RecipeStep, {
        foreignKey: 'recipe_id',
        as: 'steps'
      });

      Recipe.hasMany(models.RecipeImage, {
        foreignKey: 'recipe_id',
        as: 'images'
      });
    }
  }

  // Trạng thái xuất bản. Chỉ 'published' mới được lộ ra ngoài công khai;
  // 'draft' chỉ chủ sở hữu và admin nhìn thấy.
  Recipe.STATUS = {
    DRAFT: 'draft',
    PUBLISHED: 'published'
  };

  // Danh sách độ khó hợp lệ. Khai báo một lần tại model để validator, service
  // và view (dropdown bộ lọc) dùng chung, tránh mỗi nơi ghi cứng một bản.
  Recipe.DIFFICULTY = ['Easy', 'Medium', 'Hard'];

  Recipe.init({
    id: {
      type: DataTypes.CHAR(36),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
      allowNull: false,
    },
    user_id: {
      type: DataTypes.CHAR(36),
      allowNull: false,
    },
    title: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    slug: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    prep_time_minutes: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    cook_time_minutes: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    servings: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    difficulty: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'draft',
    },
    thumbnail_url: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    is_featured: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    // Cache của required_plan_id (NOT NULL = trả phí). Giữ lại để view và truy
    // vấn cũ chạy nguyên vẹn; recipeService đồng bộ lại ở MỌI lần ghi.
    is_premium: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    // NGUỒN SỰ THẬT cho cấp truy cập. NULL = miễn phí, ai cũng xem được.
    // Thứ bậc suy ra từ membership_plans.price nên thêm gói mới không cần sửa code.
    required_plan_id: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },

    /**
     * Trục VÒNG ĐỜI (Epic 1, Sprint B Phần 3.3) - độc lập với `status` và với
     * required_plan_id.
     *
     * Ba trục khác nhau, đừng trộn:
     *   status            -> có hiện ra ngoài không   (draft / published)
     *   required_plan_id  -> ai được xem              (trục truy cập)
     *   lifecycle_state   -> còn tồn tại không        (trục vòng đời)
     * Một công thức đã xuất bản, thu phí, vẫn có thể đang nằm trong Thùng rác.
     */
    lifecycle_state: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'active',
    },
    // Mốc được phép xoá vĩnh viễn. Chỉ có nghĩa khi đang ở 'trash'.
    purge_after: {
      type: DataTypes.DATE,
      allowNull: true,
    }
  }, {
    sequelize,
    modelName: 'Recipe',
    tableName: 'recipes',
    freezeTableName: true,
    timestamps: true,
    paranoid: true,
    underscored: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return Recipe;
};