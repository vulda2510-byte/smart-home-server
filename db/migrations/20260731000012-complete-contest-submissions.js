'use strict';

/**
 * Hoàn thiện bảng `contest_submissions`.
 *
 * Bảng được tạo ở migration 20260726000001 nhưng phần thân bị bỏ dở - trong
 * file đó còn nguyên dòng chú thích "... các trường khác (title, description,
 * image_url, v.v.)". Hậu quả: model ContestSubmission khai báo title/content/
 * image_url trong khi bảng KHÔNG có, nên mọi truy vấn chạm tới các cột này đều
 * đổ lỗi "Unknown column 'submissions.title'".
 *
 * KHÔNG tạo lại bảng - chỉ addColumn/addIndex, giữ nguyên khoá ngoại đã có
 * (contest_id -> contests CASCADE, user_id -> users CASCADE).
 *
 * GHI CHÚ VỀ CHỐNG TRÙNG BÀI DỰ THI:
 * Không đặt UNIQUE (contest_id, user_id) ở tầng DB. Bảng này soft-delete, mà
 * dòng đã soft-delete vẫn chiếm chỗ trong ràng buộc UNIQUE -> người dùng xoá
 * bài rồi sẽ KHÔNG nộp lại được nữa. Quy tắc "một người một bài mỗi cuộc thi"
 * do service kiểm tra trên các dòng chưa xoá; ở đây chỉ thêm INDEX thường để
 * phép kiểm tra đó tra cứu nhanh.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('contest_submissions', 'title', {
      type: Sequelize.STRING(255),
      allowNull: false,
      defaultValue: '',
      after: 'user_id'
    });

    await queryInterface.addColumn('contest_submissions', 'content', {
      type: Sequelize.TEXT,
      allowNull: true,
      after: 'title'
    });

    await queryInterface.addColumn('contest_submissions', 'image_url', {
      type: Sequelize.STRING(500),
      allowNull: true,
      after: 'content'
    });

    // Trạng thái duyệt bài: pending -> approved | rejected (admin quyết định).
    await queryInterface.addColumn('contest_submissions', 'status', {
      type: Sequelize.STRING(20),
      allowNull: false,
      defaultValue: 'pending',
      after: 'image_url'
    });

    await queryInterface.addColumn('contest_submissions', 'deleted_at', {
      type: Sequelize.DATE,
      allowNull: true
    });

    await queryInterface.addIndex('contest_submissions', ['status'], {
      name: 'idx_contest_submissions_status'
    });
    await queryInterface.addIndex('contest_submissions', ['deleted_at'], {
      name: 'idx_contest_submissions_deleted_at'
    });
    // Tra cứu "người này đã nộp bài cho cuộc thi này chưa" - KHÔNG unique,
    // xem ghi chú ở đầu file.
    await queryInterface.addIndex('contest_submissions', ['contest_id', 'user_id'], {
      name: 'idx_contest_submissions_contest_user'
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('contest_submissions', 'idx_contest_submissions_contest_user').catch(() => {});
    await queryInterface.removeIndex('contest_submissions', 'idx_contest_submissions_deleted_at').catch(() => {});
    await queryInterface.removeIndex('contest_submissions', 'idx_contest_submissions_status').catch(() => {});
    await queryInterface.removeColumn('contest_submissions', 'deleted_at');
    await queryInterface.removeColumn('contest_submissions', 'status');
    await queryInterface.removeColumn('contest_submissions', 'image_url');
    await queryInterface.removeColumn('contest_submissions', 'content');
    await queryInterface.removeColumn('contest_submissions', 'title');
  }
};
