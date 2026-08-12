'use strict';

/**
 * Epic 1 - Sprint B Phần 3.6 (Contest): gắn trục VÒNG ĐỜI vào `contests` và
 * `contest_submissions`.
 *
 * CHỈ HAI BẢNG. Theo đúng Bước 5 của đề bài, KHÔNG thêm cột vòng đời cho
 * `contest_winners` (bảng danh dự - không có deleted_at và không được phép có),
 * `contest_categories` (bảng nối), hay bất kỳ bảng phân tích / hạn mức nào.
 *
 * KHÔNG THÊM `publication_state`: Contest đã có SẴN hai trục riêng và cả hai
 * đều giữ nguyên -
 *   status         upcoming / ongoing / closed   -> GIAI ĐOẠN cuộc thi
 *   publish_status draft / published             -> trục xuất bản
 * Adapter dịch `publish_status` sang từ vựng chung; `status` là trạng thái
 * NGHIỆP VỤ và không bao giờ bị trộn vào vòng đời (đề bài nói rõ: Contest
 * Running != Lifecycle Trash).
 *
 * `deleted_at` (paranoid) vẫn là cơ chế xoá mềm vật lý bên dưới 'trash'.
 */

const TABLES = ['contests', 'contest_submissions'];

module.exports = {
  async up(queryInterface, Sequelize) {
    for (const table of TABLES) {
      const columns = await queryInterface.describeTable(table);

      if (!columns.lifecycle_state) {
        await queryInterface.addColumn(table, 'lifecycle_state', {
          type: Sequelize.STRING(30),
          allowNull: false,
          defaultValue: 'active'
        });
      }

      if (!columns.purge_after) {
        await queryInterface.addColumn(table, 'purge_after', {
          type: Sequelize.DATE,
          allowNull: true
        });
      }

      await queryInterface.addIndex(table, ['lifecycle_state'], {
        name: `idx_${table}_lifecycle_state`
      }).catch(() => {});

      // Dòng đã xoá mềm từ trước -> đang nằm trong Thùng rác.
      await queryInterface.sequelize.query(
        `UPDATE \`${table}\` SET lifecycle_state = 'trash' WHERE deleted_at IS NOT NULL`
      );
    }
  },

  async down(queryInterface) {
    for (const table of TABLES) {
      await queryInterface.removeIndex(table, `idx_${table}_lifecycle_state`).catch(() => {});
      await queryInterface.removeColumn(table, 'purge_after').catch(() => {});
      await queryInterface.removeColumn(table, 'lifecycle_state').catch(() => {});
    }
  }
};
