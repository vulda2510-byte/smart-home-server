'use strict';

/**
 * Bảng NGƯỜI NHẬN (Sprint 6).
 *
 * Tách khỏi `announcements` vì trạng thái đọc / xoá là của TỪNG người: A đọc
 * rồi không làm B mất chấm "chưa đọc", và A xoá thông báo khỏi hộp của mình
 * không được xoá của B ("Manual delete affects only themselves").
 *
 * paranoid: xoá thủ công là soft-delete trên chính dòng người nhận này.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('announcement_recipients', {
      // CHAR(100) để khớp announcements.id và users.id - xem chú thích trong
      // migration tạo bảng announcements.
      id: {
        type: Sequelize.CHAR(100),
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.UUIDV4
      },
      announcement_id: {
        type: Sequelize.CHAR(100),
        allowNull: false,
        references: { model: 'announcements', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      user_id: {
        type: Sequelize.CHAR(100),
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      // NULL = chưa đọc. Dùng mốc thời gian thay cờ boolean để tab "Read" sắp
      // xếp được theo lúc đọc mà không cần thêm cột.
      read_at: { type: Sequelize.DATE, allowNull: true },
      // Kênh THỰC SỰ đã gửi tới người này. Có thể hẹp hơn announcements.channel
      // khi người dùng đã tắt nhận email.
      delivered_channel: {
        type: Sequelize.ENUM('website', 'email', 'website_email'),
        allowNull: false,
        defaultValue: 'website'
      },
      email_sent_at: { type: Sequelize.DATE, allowNull: true },
      // Đã bắn nhắc "sắp hết hạn" chưa - để nhắc đúng MỘT lần cho mỗi người.
      reminded_at: { type: Sequelize.DATE, allowNull: true },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      },
      deleted_at: { type: Sequelize.DATE, allowNull: true }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    // Một người chỉ nhận một bản của cùng một thông báo.
    await queryInterface.addIndex('announcement_recipients', ['announcement_id', 'user_id'], {
      name: 'uq_announcement_recipient',
      unique: true
    });
    // Truy vấn nóng nhất: hộp thông báo của một người, chưa đọc lên trước.
    await queryInterface.addIndex('announcement_recipients', ['user_id', 'read_at'], {
      name: 'idx_announcement_recipient_user_read'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('announcement_recipients');
  }
};
