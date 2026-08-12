'use strict';

/**
 * Epic 1 - Sprint B Phần 3.3: gắn trục VÒNG ĐỜI vào `recipes`.
 *
 * Module lớn nhất dự án. Sáu bảng con có khoá ngoại ON DELETE CASCADE
 * (recipe_categories, recipe_images, recipe_ingredients, recipe_steps,
 * recipe_tags, saved_recipes) và HAI bảng tương tác đa hình KHÔNG có khoá ngoại
 * (comments, likes - phân biệt bằng target_type='recipe').
 *
 * KHÔNG THÊM `publication_state` (Bước 5): `recipes.status` đã là nguồn sự thật
 * duy nhất của trục xuất bản. Quyền xem nội dung thu phí (is_premium /
 * required_plan_id) cũng KHÔNG đụng tới - đó là trục truy cập, không phải trục
 * vòng đời.
 *
 * `deleted_at` (paranoid) vẫn là cơ chế xoá mềm vật lý bên dưới 'trash', nên
 * không một truy vấn công khai nào phải sửa.
 */

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('recipes');

    if (!columns.lifecycle_state) {
      await queryInterface.addColumn('recipes', 'lifecycle_state', {
        type: Sequelize.STRING(30),
        allowNull: false,
        defaultValue: 'active'
      });
    }

    if (!columns.purge_after) {
      await queryInterface.addColumn('recipes', 'purge_after', {
        type: Sequelize.DATE,
        allowNull: true
      });
    }

    await queryInterface.addIndex('recipes', ['lifecycle_state'], {
      name: 'idx_recipes_lifecycle_state'
    }).catch(() => {});

    // Công thức đã xoá mềm từ trước -> đang nằm trong Thùng rác.
    await queryInterface.sequelize.query(
      "UPDATE recipes SET lifecycle_state = 'trash' WHERE deleted_at IS NOT NULL"
    );
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('recipes', 'idx_recipes_lifecycle_state').catch(() => {});
    await queryInterface.removeColumn('recipes', 'purge_after').catch(() => {});
    await queryInterface.removeColumn('recipes', 'lifecycle_state').catch(() => {});
  }
};
