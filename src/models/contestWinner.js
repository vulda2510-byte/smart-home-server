'use strict';
const { Model, DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  class ContestWinner extends Model {
    static associate(models) {
      ContestWinner.belongsTo(models.Contest, { as: 'contest', foreignKey: 'contest_id' });
      ContestWinner.belongsTo(models.User, { as: 'user', foreignKey: 'user_id' });
      ContestWinner.belongsTo(models.ContestSubmission, { as: 'submission', foreignKey: 'submission_id' });
      // Ai đã thu hồi giải này (Hall of Fame) - alias khác 'user' để không
      // nhầm với NGƯỜI THẮNG.
      ContestWinner.belongsTo(models.User, { as: 'revoker', foreignKey: 'revoked_by' });
    }
  }

  /**
   * Vòng đời TRƯNG BÀY trong Hall of Fame (Sprint 5 Extension).
   *
   * 'revoked' KHÔNG xoá bản ghi: cuộc thi vẫn giữ nguyên lịch sử trao giải,
   * Hall of Fame chỉ ẩn đi và trang chi tiết cuộc thi hiện "Winner revoked".
   */
  ContestWinner.STATUS = {
    ACTIVE: 'active',
    REVOKED: 'revoked'
  };

  /**
   * Các cột Hall of Fame ĐƯỢC PHÉP sửa.
   *
   * Khai báo tại model để service, validator và view dùng chung một danh sách.
   * contest_id / user_id / submission_id / rank CỐ Ý không có mặt ở đây: đổi
   * người thắng hay đổi hạng vẫn phải làm ở Contest Detail > Winner Panel.
   */
  ContestWinner.HALL_OF_FAME_EDITABLE = [
    'prize', 'award_description', 'story', 'display_image',
    'display_order', 'is_featured', 'is_public'
  ];

  ContestWinner.init({
    id: {
      type: DataTypes.STRING(100),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4
    },
    contest_id: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    user_id: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    submission_id: {
      type: DataTypes.STRING(100),
      allowNull: true
    },
    rank: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    prize: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    // --- Hall of Fame (Sprint 5 Extension) - chỉ liên quan tới TRƯNG BÀY ---
    status: {
      type: DataTypes.ENUM('active', 'revoked'),
      allowNull: false,
      defaultValue: 'active'
    },
    is_public: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    is_featured: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    award_description: { type: DataTypes.TEXT, allowNull: true },
    story: { type: DataTypes.TEXT, allowNull: true },
    display_image: { type: DataTypes.STRING(500), allowNull: true },
    revoke_reason: { type: DataTypes.TEXT, allowNull: true },
    revoked_at: { type: DataTypes.DATE, allowNull: true },
    revoked_by: { type: DataTypes.STRING(100), allowNull: true }
  }, {
    sequelize,
    modelName: 'ContestWinner',
    tableName: 'contest_winners',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });

  return ContestWinner;
};