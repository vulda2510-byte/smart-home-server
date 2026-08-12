'use strict';
const { Model } = require('sequelize');

/**
 * MỘT NGƯỜI NHẬN một thông báo.
 *
 * Trạng thái đọc và việc xoá thủ công đều nằm ở dòng này, nên hai người nhận
 * cùng một thông báo hoàn toàn độc lập với nhau.
 */
module.exports = (sequelize, DataTypes) => {
  class AnnouncementRecipient extends Model {
    static associate(models) {
      AnnouncementRecipient.belongsTo(models.Announcement, {
        as: 'announcement', foreignKey: 'announcement_id'
      });
      AnnouncementRecipient.belongsTo(models.User, { as: 'user', foreignKey: 'user_id' });
    }
  }

  AnnouncementRecipient.init({
    // STRING(100) để khớp Announcement.id và users.id - xem chú thích trong
    // src/models/announcement.js.
    id: {
      type: DataTypes.STRING(100),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
      allowNull: false
    },
    announcement_id: { type: DataTypes.STRING(100), allowNull: false },
    user_id: { type: DataTypes.STRING(100), allowNull: false },
    read_at: { type: DataTypes.DATE, allowNull: true },
    delivered_channel: {
      type: DataTypes.ENUM('website', 'email', 'website_email'),
      allowNull: false,
      defaultValue: 'website'
    },
    email_sent_at: { type: DataTypes.DATE, allowNull: true },
    reminded_at: { type: DataTypes.DATE, allowNull: true }
  }, {
    sequelize,
    modelName: 'AnnouncementRecipient',
    tableName: 'announcement_recipients',
    timestamps: true,
    // Người dùng xoá thông báo khỏi hộp của mình = soft-delete dòng này.
    paranoid: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return AnnouncementRecipient;
};
