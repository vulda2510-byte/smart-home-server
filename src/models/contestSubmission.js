'use strict';
const { Model, DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  class ContestSubmission extends Model {
    static associate(models) {
      ContestSubmission.belongsTo(models.Contest, { as: 'contest', foreignKey: 'contest_id' });
      ContestSubmission.belongsTo(models.User, { as: 'user', foreignKey: 'user_id' });
      ContestSubmission.hasOne(models.ContestWinner, { as: 'winner', foreignKey: 'submission_id' });
    }
  }

  /**
   * Trạng thái duyệt bài dự thi.
   * Bài mới luôn ở 'pending'; chỉ admin được chuyển sang approved/rejected.
   * (Cùng quy ước "chỉ trạng thái công khai mới lộ ra ngoài" như Recipe/Tip.)
   */
  ContestSubmission.STATUS = {
    PENDING: 'pending',
    APPROVED: 'approved',
    REJECTED: 'rejected'
  };

  ContestSubmission.init({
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
    title: {
      type: DataTypes.STRING(255),
      allowNull: false
    },
    image_url: {
      type: DataTypes.STRING(500),
      allowNull: true
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    /**
     * Trục VÒNG ĐỜI (Epic 1, Sprint B Phần 3.6) - độc lập với `status`.
     *
     * status = kết quả DUYỆT bài (pending / approved / rejected).
     * lifecycle_state = bài dự thi còn tồn tại không (active / trash).
     * Một bài ĐÃ DUYỆT vẫn xoá được; một bài trong Thùng rác vẫn giữ nguyên
     * kết quả duyệt của nó.
     */
    lifecycle_state: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'active'
    },
    purge_after: { type: DataTypes.DATE, allowNull: true },

    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'pending'
    }
  }, {
    sequelize,
    modelName: 'ContestSubmission',
    tableName: 'contest_submissions',
    timestamps: true,
    // Soft delete: xoá bài dự thi không được làm mất lịch sử của cuộc thi.
    paranoid: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return ContestSubmission;
};