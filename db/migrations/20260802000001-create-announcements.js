'use strict';

/**
 * Bảng NỘI DUNG thông báo (Sprint 6).
 *
 * Một dòng ở đây là MỘT nội dung được soạn ra - do người dùng viết tay
 * (Announcement) hoặc do hệ thống tự sinh (Activity / System Notification).
 * Việc AI NHẬN nội dung đó nằm ở bảng `announcement_recipients`, nên một
 * thông báo gửi cho 1.000 người vẫn chỉ có đúng một dòng nội dung.
 *
 * Không tạo bảng "notification" thứ hai: Announcement là tính năng người dùng
 * nhìn thấy, Notification chỉ là tên gọi hạ tầng của cùng một cấu trúc này.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('announcements', {
      // CHAR(100), KHÔNG PHẢI CHAR(36): users.id trong dự án này là một chuỗi
      // có tiền tố vai trò ('usr-11111111-1111-1111-1111-111111111111', 40
      // ký tự), không phải UUID trần. Mọi cột id/khoá ngoại trong dự án
      // (contests.id, contest_winners.user_id...) đều rộng 100 để khớp quy
      // ước đó - bảng này phải theo cùng quy ước, không tự bịa khuôn riêng.
      id: {
        type: Sequelize.CHAR(100),
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.UUIDV4
      },
      // recipe | tips | contest | system | global
      type: {
        type: Sequelize.ENUM('recipe', 'tips', 'contest', 'system', 'global'),
        allowNull: false,
        defaultValue: 'system'
      },
      // Nguồn gốc: nội dung nào đã sinh ra thông báo này ('recipe', 'tip',
      // 'contest', 'contest_winner', 'subscription', 'announcement'...).
      // Để trống với thông báo viết tay không gắn với nội dung cụ thể.
      source_type: {
        type: Sequelize.STRING(50),
        allowNull: true
      },
      source_id: {
        type: Sequelize.STRING(100),
        allowNull: true
      },
      // NULL = do hệ thống sinh ra (không ai "gửi"), nên cũng không tính vào
      // hạn mức ngày/tuần của bất kỳ ai.
      sender_id: {
        // Phải khớp CHAR(100) của users.id (xem chú thích ở cột `id` phía trên).
        type: Sequelize.CHAR(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      title: {
        type: Sequelize.STRING(255),
        allowNull: false
      },
      content: {
        type: Sequelize.TEXT,
        allowNull: false
      },
      // Phạm vi người nhận. 'user' dùng cho thông báo cá nhân (bài của bạn đã
      // được duyệt), 'role' cho một hạng thành viên, 'all' cho toàn site.
      audience: {
        type: Sequelize.ENUM('all', 'role', 'user'),
        allowNull: false,
        defaultValue: 'all'
      },
      audience_role: {
        type: Sequelize.STRING(50),
        allowNull: true
      },
      audience_user_id: {
        type: Sequelize.CHAR(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      // Kênh gửi do ADMIN quyết định. Premium/VIP không bao giờ ghi được
      // 'email' hay 'website_email' vào đây - service chặn ở tầng nghiệp vụ.
      channel: {
        type: Sequelize.ENUM('website', 'email', 'website_email'),
        allowNull: false,
        defaultValue: 'website'
      },
      // pending -> approved -> published, hoặc rejected. archived là trạng thái
      // admin cất đi mà không xoá.
      status: {
        type: Sequelize.ENUM('pending', 'approved', 'published', 'rejected', 'archived'),
        allowNull: false,
        defaultValue: 'pending'
      },
      // Thông báo tự động không đi qua vòng duyệt và không hiện ở hàng chờ.
      is_automatic: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      reject_reason: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      reviewed_by: {
        type: Sequelize.CHAR(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      approved_at: { type: Sequelize.DATE, allowNull: true },
      published_at: { type: Sequelize.DATE, allowNull: true },
      // published_at + 30 ngày. Quá hạn thì bị dọn, đã đọc hay chưa cũng vậy.
      expires_at: { type: Sequelize.DATE, allowNull: true },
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

    // Hàng chờ duyệt của admin và danh sách "đã gửi" của người dùng.
    await queryInterface.addIndex('announcements', ['status', 'created_at'], {
      name: 'idx_announcements_status_created'
    });
    await queryInterface.addIndex('announcements', ['sender_id', 'created_at'], {
      name: 'idx_announcements_sender_created'
    });
    // Đếm hạn mức ngày/tuần lọc theo sender + type nên đánh chỉ mục kèm.
    await queryInterface.addIndex('announcements', ['sender_id', 'type'], {
      name: 'idx_announcements_sender_type'
    });
    // Quét dọn theo hạn lưu trữ.
    await queryInterface.addIndex('announcements', ['expires_at'], {
      name: 'idx_announcements_expires'
    });
    // Chống sinh trùng thông báo tự động cho cùng một nguồn.
    await queryInterface.addIndex('announcements', ['source_type', 'source_id'], {
      name: 'idx_announcements_source'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('announcements');
  }
};
