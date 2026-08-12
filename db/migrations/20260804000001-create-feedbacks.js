'use strict';

/**
 * Sprint 7, Phần 2 - bảng `feedbacks`.
 *
 * Khách và thành viên dùng CHUNG một bảng (user_id NULL = khách), nên hộp thư
 * quản trị chỉ đọc một nguồn duy nhất khi lọc, tìm kiếm và phân trang.
 *
 * Mọi khoá ngoại trỏ tới users.id đều là CHAR(100): id trong dự án này là chuỗi
 * có tiền tố vai trò ('usr-...'), không phải UUID trần.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('feedbacks', {
      id: {
        type: Sequelize.STRING(100),
        primaryKey: true,
        allowNull: false
      },
      ticket_number: {
        type: Sequelize.STRING(30),
        allowNull: false,
        unique: true
      },
      // NULL = khách gửi. ON DELETE SET NULL: xoá tài khoản không được làm mất
      // góp ý đã nhận, nó chỉ trở thành ẩn danh.
      user_id: {
        type: Sequelize.STRING(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },

      guest_name: { type: Sequelize.STRING(150), allowNull: true },
      guest_email: { type: Sequelize.STRING(255), allowNull: true },
      guest_phone: { type: Sequelize.STRING(50), allowNull: true },

      rating: { type: Sequelize.INTEGER, allowNull: false },
      category: {
        type: Sequelize.ENUM(
          'bug_report', 'ui_ux', 'recipe_content', 'contest',
          'membership', 'performance', 'suggestion', 'other'
        ),
        allowNull: false,
        defaultValue: 'other'
      },
      message: { type: Sequelize.TEXT, allowNull: false },

      status: {
        type: Sequelize.ENUM('new', 'in_progress', 'resolved', 'archived', 'spam'),
        allowNull: false,
        defaultValue: 'new'
      },

      source_type: { type: Sequelize.STRING(50), allowNull: true },
      source_id: { type: Sequelize.STRING(100), allowNull: true },
      page_url: { type: Sequelize.STRING(500), allowNull: true },

      ip_address: { type: Sequelize.STRING(45), allowNull: true },
      user_agent: { type: Sequelize.STRING(500), allowNull: true },
      browser: { type: Sequelize.STRING(100), allowNull: true },
      platform: { type: Sequelize.STRING(100), allowNull: true },
      device_type: { type: Sequelize.STRING(50), allowNull: true },
      was_logged_in: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },

      admin_note: { type: Sequelize.TEXT, allowNull: true },

      reply_message: { type: Sequelize.TEXT, allowNull: true },
      replied_at: { type: Sequelize.DATE, allowNull: true },
      replied_by: {
        type: Sequelize.STRING(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },

      withdrawn_at: { type: Sequelize.DATE, allowNull: true },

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

    // Hộp thư quản trị luôn lọc theo trạng thái rồi xếp theo ngày gửi.
    await queryInterface.addIndex('feedbacks', ['status', 'created_at'], {
      name: 'idx_feedbacks_status_created'
    });
    // Trang "Profile > Feedback" chỉ đọc góp ý của chính người dùng.
    await queryInterface.addIndex('feedbacks', ['user_id', 'created_at'], {
      name: 'idx_feedbacks_user_created'
    });
    // Thống kê theo danh mục / điểm số.
    await queryInterface.addIndex('feedbacks', ['category'], {
      name: 'idx_feedbacks_category'
    });
    // Chặn spam theo IP đọc đúng cặp cột này.
    await queryInterface.addIndex('feedbacks', ['ip_address', 'created_at'], {
      name: 'idx_feedbacks_ip_created'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('feedbacks');
  }
};
