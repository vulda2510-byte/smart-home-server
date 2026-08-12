'use strict';

/**
 * Epic 1 - Sprint B Phần 3.1: gắn trục VÒNG ĐỜI vào `rules` và `faqs`.
 *
 * Sprint A Quyết định 1: trạng thái vòng đời nằm TRONG bảng của từng thực thể,
 * không có bảng lifecycle_records. Đây là hai module đầu tiên nhận cột đó.
 *
 * CHỈ THÊM MỘT TRỤC, KHÔNG THÊM TRỤC XUẤT BẢN:
 * Sprint A Quyết định 2 chốt hai trục độc lập, nhưng cả hai module ĐÃ CÓ SẴN
 * trục xuất bản của mình:
 *   rules.published  BOOLEAN                    -> draft / published
 *   faqs.status      draft/published/hidden     -> đúng ba trạng thái xuất bản
 * Thêm một cột `publication_state` nữa sẽ tạo NGUỒN SỰ THẬT THỨ HAI cho cùng
 * một thông tin, và mọi truy vấn công khai đang lọc theo cột cũ sẽ phải ghi
 * đúp. Adapter của từng module dịch cột sẵn có sang từ vựng chung - đó chính là
 * việc adapter sinh ra để làm (Sprint A Quyết định 4).
 *
 * KHÔNG ĐỘNG VÀO ENUM NÀO: `faqs.status` giữ nguyên cả bốn giá trị. Giá trị
 * 'archived' từ nay do trục vòng đời nắm; adapter giữ hai bên khớp nhau nên mọi
 * truy vấn cũ vẫn chạy đúng.
 *
 * `deleted_at` (paranoid) VẪN LÀ cơ chế xoá mềm vật lý. `lifecycle_state` là
 * trạng thái QUY TRÌNH. Hai thứ khác nhau: một dòng ở 'trash' thì deleted_at
 * cũng được đặt, nên mọi truy vấn công khai sẵn có tự động không thấy nó nữa -
 * không phải sửa một câu truy vấn nào.
 */

const TABLES = ['rules', 'faqs'];

module.exports = {
  async up(queryInterface, Sequelize) {
    for (const table of TABLES) {
      const columns = await queryInterface.describeTable(table);

      // Idempotent - xem quy tắc migration đã chốt ở bản hotfix ổn định chuỗi.
      if (!columns.lifecycle_state) {
        await queryInterface.addColumn(table, 'lifecycle_state', {
          type: Sequelize.STRING(30),
          allowNull: false,
          defaultValue: 'active'
        });
      }

      /**
       * Mốc được phép xoá vĩnh viễn. Chỉ có ý nghĩa khi dòng đang ở 'trash'.
       *
       * KHÔNG thêm `delete_execute_at`: hai module này thuộc nhóm A (Simple
       * Delete) - quản trị viên tự xoá nội dung tham chiếu của chính mình, nên
       * không có cửa sổ hoàn tác đếm ngược. Thêm một cột luôn NULL chỉ làm nặng
       * bảng. Module nhóm B sẽ có cột đó khi tới lượt.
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
    }

    // ----------------------------------------------------------------
    // Lấp trạng thái cho dữ liệu ĐANG CÓ
    // ----------------------------------------------------------------
    // Không có bước này thì mọi dòng cũ đều mang giá trị mặc định 'active', kể
    // cả những dòng admin đã xoá - và chúng sẽ hiện ra trong Trash Center sau
    // này như thể vừa mới bị xoá.

    // Dòng đã xoá mềm -> đang ở Thùng rác.
    for (const table of TABLES) {
      await queryInterface.sequelize.query(
        `UPDATE \`${table}\` SET lifecycle_state = 'trash' WHERE deleted_at IS NOT NULL`
      );
    }

    /**
     * FAQ có 'archived' nằm trong cột status - đó là trạng thái VÒNG ĐỜI đứng
     * nhầm chỗ (Sprint A đã chỉ ra). Chuyển nó sang đúng trục.
     *
     * Cột status GIỮ NGUYÊN giá trị 'archived': hai bên khớp nhau nên trang
     * quản trị và mọi bộ lọc sẵn có không đổi hành vi, còn engine từ nay đọc
     * lifecycle_state.
     */
    await queryInterface.sequelize.query(
      `UPDATE faqs SET lifecycle_state = 'archived'
       WHERE status = 'archived' AND deleted_at IS NULL`
    );
  },

  async down(queryInterface) {
    for (const table of TABLES) {
      await queryInterface.removeIndex(table, `idx_${table}_lifecycle_state`).catch(() => {});
      await queryInterface.removeColumn(table, 'purge_after').catch(() => {});
      await queryInterface.removeColumn(table, 'lifecycle_state').catch(() => {});
    }
  }
};
