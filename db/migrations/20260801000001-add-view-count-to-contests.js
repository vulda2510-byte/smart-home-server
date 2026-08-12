'use strict';

/**
 * Thêm `contests.view_count`.
 *
 * VÌ SAO CẦN: Sprint 3 (Contest User Center) yêu cầu trang Statistics hiển thị
 * số lượt xem của từng cuộc thi. Toàn bộ schema hiện tại KHÔNG có cột nào đếm
 * lượt xem (đã rà `src/models` và `db/migrations`), nên nếu không thêm thì thẻ
 * "Views" trên trang thống kê sẽ luôn rỗng.
 *
 * PHẠM VI: đúng MỘT cột cộng thêm, không sửa cột nào đang có, không đụng bảng
 * khác. Bộ đếm được tăng ở repository khi trang chi tiết đọc cuộc thi, và KHÔNG
 * tăng khi chính tác giả xem bài của mình (xem contest.repository.incrementViewCount)
 * để con số phản ánh người xem thật.
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('contests');
    if (table.view_count) return; // idempotent: chạy lại không lỗi

    await queryInterface.addColumn('contests', 'view_count', {
      type: Sequelize.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
      after: 'is_banned'
    });
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable('contests');
    if (!table.view_count) return;
    await queryInterface.removeColumn('contests', 'view_count');
  }
};
