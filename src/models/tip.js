'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class Tip extends Model {
    static associate(models) {
      Tip.belongsTo(models.User, {
        foreignKey: 'user_id',
        as: 'author'
      });

      // Dùng lại đúng bảng categories của Recipes - không có danh mục riêng
      // cho Tips, nên bộ lọc hai section luôn khớp nhau.
      Tip.belongsToMany(models.Category, {
        through: models.TipCategory,
        foreignKey: 'tip_id',
        otherKey: 'category_id',
        as: 'categories'
      });
    }
  }

  // Trạng thái xuất bản - cùng quy ước với Recipe.STATUS: chỉ 'published' mới
  // lộ ra ngoài, 'draft' chỉ chủ sở hữu và admin nhìn thấy.
  Tip.STATUS = {
    DRAFT: 'draft',
    PUBLISHED: 'published'
  };

  // Số ngày một tip còn được gắn nhãn "Latest". Khai báo tại model để service
  // và view dùng chung một con số, không ghi cứng ở hai nơi.
  Tip.LATEST_WINDOW_DAYS = 14;

  Tip.init({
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
    content: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    thumbnail_url: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'draft',
    },
    // Chỉ admin được bật (Manage Featured Tips trong ma trận quyền).
    is_featured: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },

    /**
     * Trục VÒNG ĐỜI (Epic 1, Sprint B Phần 3.2) - độc lập với `status`.
     *
     * `status` trả lời "có hiện ra ngoài không" (draft / published); cột này
     * trả lời "còn tồn tại không". Một bài đã xuất bản vẫn có thể đang nằm
     * trong Thùng rác. Từ vựng hợp lệ do LifecycleEvent.LIFECYCLE_STATES giữ.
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
    modelName: 'Tip',
    tableName: 'tips',
    freezeTableName: true,
    timestamps: true,
    paranoid: true,
    underscored: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return Tip;
};
