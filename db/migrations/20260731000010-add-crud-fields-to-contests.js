'use strict';

/**
 * Bổ sung cho bảng `contests` những cột mà vòng đời CRUD bắt buộc phải có.
 * CHỈ thêm đúng 3 cột - mọi thứ khác (title, description, dates, rules,
 * prize_details, type, scale, is_featured…) đã có sẵn và được dùng lại nguyên vẹn.
 *
 *  1. thumbnail_url  - ảnh đại diện, cùng tên cột với recipes/tips nên tầng
 *                      upload và các view dùng chung được một quy ước.
 *
 *  2. publish_status - nháp / đã xuất bản.
 *
 *     LƯU Ý QUAN TRỌNG: KHÔNG dùng lại cột `status` có sẵn. Hai khái niệm này
 *     khác nhau và đề bài yêu cầu CẢ HAI:
 *        status         = giai đoạn của cuộc thi  (upcoming | ongoing | closed)
 *                         -> phục vụ bộ lọc "Status filter" công khai
 *        publish_status = trạng thái biên tập     (draft | published)
 *                         -> phục vụ Draft / Publish của tác giả
 *     Gộp chung sẽ khiến "cuộc thi đã kết thúc" và "bản nháp" không phân biệt được.
 *
 *  3. deleted_at     - soft delete, cùng cơ chế paranoid với recipes/tips.
 *
 * Dữ liệu cũ được backfill thành 'published' để không có cuộc thi đang hiển thị
 * nào đột ngột biến mất khỏi trang công khai sau khi chạy migration.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('contests', 'thumbnail_url', {
      type: Sequelize.STRING(255),
      allowNull: true,
      after: 'prize_details'
    });

    await queryInterface.addColumn('contests', 'publish_status', {
      type: Sequelize.STRING(20),
      allowNull: false,
      defaultValue: 'draft',
      after: 'status'
    });

    await queryInterface.addColumn('contests', 'deleted_at', {
      type: Sequelize.DATE,
      allowNull: true
    });

    // Mọi cuộc thi đã tồn tại trước sprint này đều đang công khai.
    await queryInterface.sequelize.query(
      "UPDATE `contests` SET `publish_status` = 'published'"
    );

    await queryInterface.addIndex('contests', ['publish_status'], {
      name: 'idx_contests_publish_status'
    });
    await queryInterface.addIndex('contests', ['deleted_at'], {
      name: 'idx_contests_deleted_at'
    });
    // Sắp xếp "Closing Soon" chạy trên chính cột này.
    await queryInterface.addIndex('contests', ['end_date'], {
      name: 'idx_contests_end_date'
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('contests', 'idx_contests_end_date').catch(() => {});
    await queryInterface.removeIndex('contests', 'idx_contests_deleted_at').catch(() => {});
    await queryInterface.removeIndex('contests', 'idx_contests_publish_status').catch(() => {});
    await queryInterface.removeColumn('contests', 'deleted_at');
    await queryInterface.removeColumn('contests', 'publish_status');
    await queryInterface.removeColumn('contests', 'thumbnail_url');
  }
};
