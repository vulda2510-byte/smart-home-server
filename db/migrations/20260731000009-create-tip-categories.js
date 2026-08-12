'use strict';

/**
 * Bảng nối `tip_categories`.
 *
 * Tips DÙNG LẠI bảng `categories` có sẵn (cùng nguồn với Recipes) nên bộ lọc
 * danh mục của hai section luôn hiển thị đúng một danh sách - không có bảng
 * "tip_category" riêng nào bị nhân bản.
 *
 * Cấu trúc sao chép đúng recipe_categories: khoá chính kép, CASCADE khi tip bị
 * xoá, RESTRICT để không xoá mất một category vẫn đang được dùng.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('tip_categories', {
      tip_id: { type: Sequelize.CHAR(100), allowNull: false, primaryKey: true },
      category_id: { type: Sequelize.CHAR(100), allowNull: false, primaryKey: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    await queryInterface.addConstraint('tip_categories', {
      fields: ['tip_id'], type: 'foreign key', name: 'fk_tip_categories_tip_id',
      references: { table: 'tips', field: 'id' },
      onDelete: 'CASCADE', onUpdate: 'CASCADE'
    });

    await queryInterface.addConstraint('tip_categories', {
      fields: ['category_id'], type: 'foreign key', name: 'fk_tip_categories_category_id',
      references: { table: 'categories', field: 'id' },
      onDelete: 'RESTRICT', onUpdate: 'CASCADE'
    });

    await queryInterface.addIndex('tip_categories', ['category_id'], {
      name: 'idx_tip_categories_category_id'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('tip_categories');
  }
};
