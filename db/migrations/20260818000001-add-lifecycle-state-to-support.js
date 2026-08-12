'use strict';

/**
 * Epic 1 - Sprint B Phần 3.4: gắn trục VÒNG ĐỜI vào ba module Hỗ trợ
 * (`feedbacks`, `contacts`, `faq_questions`).
 *
 * KHÁC BA PHẦN TRƯỚC Ở MỘT ĐIỂM QUYẾT ĐỊNH: ba bảng này KHÔNG BAO GIỜ được xoá
 * vĩnh viễn (Sprint A Quyết định 12). Lý do nằm ngay trong dữ liệu: cả ba đọc
 * cả dòng ĐÃ XOÁ MỀM (paranoid: false) khi cấp mã phiếu, để một mã FB- / CT- /
 * QN- đã dùng không bao giờ được cấp lại. Xoá thật một dòng là phá đúng bất
 * biến đó. Lệnh cấm được cài ở beforePurge của từng adapter - tức là ở tầng quy
 * tắc nghiệp vụ, nơi không một thay đổi cấu hình nào bật lại được.
 *
 * KHÔNG ĐỘNG VÀO CỘT `status`. Với phiếu hỗ trợ, status (new / in_progress /
 * resolved / archived / spam) là trục QUY TRÌNH XỬ LÝ, không phải trục tồn tại:
 * 'archived' ở đây nghĩa là "đã xử lý xong và cất hồ sơ", chứ không phải "sắp
 * bị xoá". Vì thế KHÔNG chuyển 'archived' sang lifecycle_state như đã làm với
 * FAQ - ở FAQ, 'archived' nằm lẫn trong ENUM xuất bản nên đúng là trạng thái
 * vòng đời đứng nhầm chỗ; ở đây thì không. Hai module, hai kết luận khác nhau,
 * và đó là chủ ý.
 *
 * Hệ quả: lifecycle_state của ba bảng này chỉ có hai giá trị thực tế -
 * 'active' và 'trash'.
 */

const TABLES = ['feedbacks', 'contacts', 'faq_questions'];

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

      /**
       * Cột này CỐ Ý luôn NULL với ba bảng Hỗ trợ - không có gì để dọn vì không
       * có bước xoá vĩnh viễn. Vẫn thêm để mọi module trên nền tảng có cùng một
       * hình dạng cột, và để Trash Center (Sprint F) không phải viết một nhánh
       * riêng cho ba bảng này.
       */
      if (!columns.purge_after) {
        await queryInterface.addColumn(table, 'purge_after', {
          type: Sequelize.DATE,
          allowNull: true
        });
      }

      await queryInterface.addIndex(table, ['lifecycle_state'], {
        name: `idx_${table}_lifecycle_state`
      }).catch(() => {});

      // Phiếu đã xoá mềm từ trước -> đang nằm trong Thùng rác.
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
