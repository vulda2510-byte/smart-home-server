'use strict';
const { Model } = require('sequelize');

/**
 * NỘI DUNG một thông báo.
 *
 * Toàn bộ danh sách hợp lệ (type / status / audience / channel) khai báo ở đây
 * và được validator, service lẫn view dùng lại - không nơi nào viết lại chuỗi
 * 'published' hay 'website_email' bằng tay.
 */
module.exports = (sequelize, DataTypes) => {
  class Announcement extends Model {
    static associate(models) {
      Announcement.belongsTo(models.User, { as: 'sender', foreignKey: 'sender_id' });
      Announcement.belongsTo(models.User, { as: 'reviewer', foreignKey: 'reviewed_by' });
      Announcement.belongsTo(models.User, { as: 'targetUser', foreignKey: 'audience_user_id' });
      Announcement.hasMany(models.AnnouncementRecipient, {
        as: 'recipients', foreignKey: 'announcement_id'
      });
    }
  }

  // Loại thông báo - đúng năm loại theo đề bài.
  Announcement.TYPES = {
    RECIPE: 'recipe',
    TIPS: 'tips',
    CONTEST: 'contest',
    SYSTEM: 'system',
    GLOBAL: 'global'
  };

  Announcement.STATUS = {
    PENDING: 'pending',
    APPROVED: 'approved',
    PUBLISHED: 'published',
    REJECTED: 'rejected',
    ARCHIVED: 'archived'
  };

  Announcement.AUDIENCE = {
    ALL: 'all',
    ROLE: 'role',
    USER: 'user'
  };

  Announcement.CHANNELS = {
    WEBSITE: 'website',
    EMAIL: 'email',
    WEBSITE_EMAIL: 'website_email'
  };

  Announcement.init({
    // CHAR(100), KHÔNG PHẢI CHAR(36): users.id trong dự án này là chuỗi có
    // tiền tố vai trò ('usr-11111111-1111-1111-1111-111111111111', 40 ký tự),
    // không phải UUID trần. Mọi id/khoá ngoại khác trong dự án (Contest.id,
    // Contest.author_id, ContestWinner.user_id...) đều khai báo STRING(100) -
    // bảng này phải theo đúng quy ước đó, không tự bịa khuôn định danh riêng.
    id: {
      type: DataTypes.STRING(100),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
      allowNull: false
    },
    type: {
      type: DataTypes.ENUM(...Object.values(Announcement.TYPES)),
      allowNull: false,
      defaultValue: Announcement.TYPES.SYSTEM
    },
    source_type: { type: DataTypes.STRING(50), allowNull: true },
    source_id: { type: DataTypes.STRING(100), allowNull: true },
    sender_id: { type: DataTypes.STRING(100), allowNull: true },
    title: { type: DataTypes.STRING(255), allowNull: false },
    content: { type: DataTypes.TEXT, allowNull: false },
    audience: {
      type: DataTypes.ENUM(...Object.values(Announcement.AUDIENCE)),
      allowNull: false,
      defaultValue: Announcement.AUDIENCE.ALL
    },
    audience_role: { type: DataTypes.STRING(50), allowNull: true },
    audience_user_id: { type: DataTypes.STRING(100), allowNull: true },
    channel: {
      type: DataTypes.ENUM(...Object.values(Announcement.CHANNELS)),
      allowNull: false,
      defaultValue: Announcement.CHANNELS.WEBSITE
    },
    status: {
      type: DataTypes.ENUM(...Object.values(Announcement.STATUS)),
      allowNull: false,
      defaultValue: Announcement.STATUS.PENDING
    },
    is_automatic: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    reject_reason: { type: DataTypes.TEXT, allowNull: true },
    reviewed_by: { type: DataTypes.STRING(100), allowNull: true },
    approved_at: { type: DataTypes.DATE, allowNull: true },
    published_at: { type: DataTypes.DATE, allowNull: true },
    expires_at: { type: DataTypes.DATE, allowNull: true },

    /**
     * Trục VÒNG ĐỜI (Epic 1, Sprint B Phần 3.5) - độc lập với `status`.
     *
     * status          = quy trình DUYỆT & PHÁT HÀNH (pending / approved /
     *                   published / rejected / archived). 'archived' ở đây
     *                   nghĩa là "rút khỏi hộp thư nhưng giữ lịch sử", tức là
     *                   một trạng thái HIỂN THỊ, không phải một chặng của
     *                   đường xoá.
     * lifecycle_state = còn tồn tại không (active / trash / purged).
     */
    lifecycle_state: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'active'
    },
    // Mốc được phép xoá vĩnh viễn. Chỉ có nghĩa khi đang ở 'trash'.
    purge_after: { type: DataTypes.DATE, allowNull: true }
  }, {
    sequelize,
    modelName: 'Announcement',
    tableName: 'announcements',
    timestamps: true,
    // Soft delete: admin xoá một thông báo không được làm mất lịch sử duyệt.
    paranoid: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return Announcement;
};
