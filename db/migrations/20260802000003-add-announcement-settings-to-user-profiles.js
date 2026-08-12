'use strict';

/**
 * Tuỳ chọn nhận thông báo (Sprint 6).
 *
 * Đặt trong `user_profiles` - bảng vốn đã là nơi chứa thiết lập cá nhân (bio,
 * phone, avatar) - thay vì dựng một bảng cấu hình thứ hai chỉ để giữ hai cờ.
 *
 * Mặc định BẬT cả hai: người dùng có sẵn phải tiếp tục nhận thông báo cho tới
 * khi họ chủ động tắt.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('user_profiles', 'allow_website_announcements', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      after: 'avatar_url'
    });
    await queryInterface.addColumn('user_profiles', 'allow_email_announcements', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      after: 'allow_website_announcements'
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('user_profiles', 'allow_email_announcements');
    await queryInterface.removeColumn('user_profiles', 'allow_website_announcements');
  }
};
