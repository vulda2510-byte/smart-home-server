'use strict';

/**
 * Epic 1 - Sprint B Phần 3.2: gắn trục VÒNG ĐỜI vào `tips`.
 *
 * Module nội dung ĐẦU TIÊN lên nền tảng. Khác Rules/FAQ ở hai điểm, và cả hai
 * đều nằm ở tầng adapter chứ không ở đây:
 *   - Tip có CHỦ SỞ HỮU (user_id), nên quyền là "chủ bài hoặc admin" chứ không
 *     phải "chỉ admin".
 *   - Tip có bảng con `tip_categories` (KHÔNG paranoid).
 *
 * KHÔNG THÊM `publication_state` (Bước 5 của đề bài): `tips.status` đã là nguồn
 * sự thật duy nhất của trục xuất bản (draft / published) và mọi truy vấn công
 * khai đang lọc theo nó. Adapter dịch sang từ vựng chung - đúng như rules.published
 * và faqs.status ở Phần 3.1.
 *
 * `deleted_at` (paranoid) vẫn là cơ chế xoá mềm vật lý bên dưới 'trash', nên
 * không một truy vấn công khai nào phải sửa.
 */

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('tips');

    if (!columns.lifecycle_state) {
      await queryInterface.addColumn('tips', 'lifecycle_state', {
        type: Sequelize.STRING(30),
        allowNull: false,
        defaultValue: 'active'
      });
    }

    // Chỉ có nghĩa khi dòng đang ở 'trash'. Không có `delete_execute_at`: Tips
    // dùng TEMPLATES.SIMPLE - không đếm ngược, không bước duyệt.
    if (!columns.purge_after) {
      await queryInterface.addColumn('tips', 'purge_after', {
        type: Sequelize.DATE,
        allowNull: true
      });
    }

    await queryInterface.addIndex('tips', ['lifecycle_state'], {
      name: 'idx_tips_lifecycle_state'
    }).catch(() => {});

    // Bài đã xoá mềm từ trước -> đang nằm trong Thùng rác. Thiếu bước này thì
    // mọi bài cũ đã xoá sẽ mang giá trị mặc định 'active' và hiện ra như vừa
    // được khôi phục.
    await queryInterface.sequelize.query(
      "UPDATE tips SET lifecycle_state = 'trash' WHERE deleted_at IS NOT NULL"
    );
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('tips', 'idx_tips_lifecycle_state').catch(() => {});
    await queryInterface.removeColumn('tips', 'purge_after').catch(() => {});
    await queryInterface.removeColumn('tips', 'lifecycle_state').catch(() => {});
  }
};
