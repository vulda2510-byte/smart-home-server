'use strict';

/**
 * Bảng `tips` - Cooking Tips.
 *
 * Thiết kế bám đúng chất lượng của bảng `recipes` (khoá ngoại, index, soft
 * delete) nhưng CHỈ giữ những cột Tips thực sự cần:
 *
 *  - KHÔNG có required_plan_id / is_premium: theo ma trận quyền, Guest và Free
 *    Member đều XEM ĐƯỢC mọi tip. Tips không phải nội dung thu phí, chỉ việc
 *    ĐĂNG tip mới yêu cầu gói trả phí - và điều đó được kiểm tra ở service,
 *    không cần cột nào trong DB.
 *  - KHÔNG có prep_time / cook_time / servings / difficulty: tip là một mẹo
 *    ngắn, không phải công thức nấu.
 *  - "Latest badge" suy ra từ created_at nên cũng không cần cột riêng.
 *
 * Kiểu CHAR(100) cho id / user_id là để khớp đúng với users.id và categories.id
 * hiện có (khoá ngoại MySQL bắt buộc hai cột cùng kiểu).
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tips', {
      id: { type: Sequelize.CHAR(100), primaryKey: true, allowNull: false },
      user_id: { type: Sequelize.CHAR(100), allowNull: false },

      title: { type: Sequelize.STRING(255), allowNull: false },
      slug: { type: Sequelize.STRING(255), allowNull: false },
      // Nội dung đầy đủ của mẹo. Phần tóm tắt trên thẻ được cắt từ đây nên
      // không có cột excerpt trùng lặp dữ liệu.
      content: { type: Sequelize.TEXT, allowNull: false },
      thumbnail_url: { type: Sequelize.STRING(255), allowNull: true },

      status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'draft' },
      is_featured: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },

      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
      deleted_at: { type: Sequelize.DATE, allowNull: true }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    await queryInterface.addConstraint('tips', {
      fields: ['slug'], type: 'unique', name: 'uq_tips_slug'
    });

    // RESTRICT giống recipes: không cho xoá cứng một user vẫn còn nội dung.
    await queryInterface.addConstraint('tips', {
      fields: ['user_id'], type: 'foreign key', name: 'fk_tips_user_id',
      references: { table: 'users', field: 'id' },
      onDelete: 'RESTRICT', onUpdate: 'CASCADE'
    });

    await queryInterface.addIndex('tips', ['user_id'], { name: 'idx_tips_user_id' });
    await queryInterface.addIndex('tips', ['status'], { name: 'idx_tips_status' });
    await queryInterface.addIndex('tips', ['deleted_at'], { name: 'idx_tips_deleted_at' });
    // Bộ lọc "Featured" và sắp xếp mặc định (mới nhất) chạy trên chính hai cột này.
    await queryInterface.addIndex('tips', ['is_featured'], { name: 'idx_tips_is_featured' });
    await queryInterface.addIndex('tips', ['created_at'], { name: 'idx_tips_created_at' });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('tips');
  }
};
