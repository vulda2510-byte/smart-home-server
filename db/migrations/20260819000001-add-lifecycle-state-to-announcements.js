'use strict';

/**
 * Epic 1 - Sprint B Phần 3.5: gắn trục VÒNG ĐỜI vào `announcements`.
 *
 * KHÔNG THÊM `publication_state`: Announcement đã có trục xuất bản riêng và nó
 * là trục GIÀU NHẤT dự án - `status` mang đủ pending / approved / published /
 * rejected / archived, cùng với approved_at, published_at, reviewed_by,
 * reject_reason. Adapter dịch cột đó sang từ vựng chung; không cột nào bị thêm
 * hay đổi nghĩa.
 *
 * `deleted_at` (paranoid) vẫn là cơ chế xoá mềm vật lý bên dưới 'trash'. Điều
 * này đặc biệt quan trọng ở đây: hộp thư của người dùng đọc qua một phép JOIN
 * BẮT BUỘC tới `announcements`, nên một thông báo vào Thùng rác sẽ tự biến mất
 * khỏi mọi hộp thư và mọi bộ đếm chưa đọc - không phải sửa một truy vấn nào.
 */

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('announcements');

    if (!columns.lifecycle_state) {
      await queryInterface.addColumn('announcements', 'lifecycle_state', {
        type: Sequelize.STRING(30),
        allowNull: false,
        defaultValue: 'active'
      });
    }

    if (!columns.purge_after) {
      await queryInterface.addColumn('announcements', 'purge_after', {
        type: Sequelize.DATE,
        allowNull: true
      });
    }

    await queryInterface.addIndex('announcements', ['lifecycle_state'], {
      name: 'idx_announcements_lifecycle_state'
    }).catch(() => {});

    // Thông báo đã xoá mềm từ trước -> đang nằm trong Thùng rác.
    await queryInterface.sequelize.query(
      "UPDATE announcements SET lifecycle_state = 'trash' WHERE deleted_at IS NOT NULL"
    );
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('announcements', 'idx_announcements_lifecycle_state').catch(() => {});
    await queryInterface.removeColumn('announcements', 'purge_after').catch(() => {});
    await queryInterface.removeColumn('announcements', 'lifecycle_state').catch(() => {});
  }
};
