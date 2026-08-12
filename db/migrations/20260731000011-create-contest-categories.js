'use strict';

/**
 * Bảng nối `contest_categories`.
 *
 * Contests DÙNG LẠI bảng `categories` có sẵn - đúng bảng mà Recipes và Tips
 * đang dùng - nên bộ lọc danh mục của cả ba module luôn hiển thị một danh sách
 * duy nhất. Không có bảng danh mục riêng cho Contest.
 *
 * Cấu trúc sao chép recipe_categories / tip_categories: khoá chính kép,
 * CASCADE khi contest bị xoá, RESTRICT để không xoá mất category đang dùng.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('contest_categories', {
      contest_id: { type: Sequelize.CHAR(100), allowNull: false, primaryKey: true },
      category_id: { type: Sequelize.CHAR(100), allowNull: false, primaryKey: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    await queryInterface.addConstraint('contest_categories', {
      fields: ['contest_id'], type: 'foreign key', name: 'fk_contest_categories_contest_id',
      references: { table: 'contests', field: 'id' },
      onDelete: 'CASCADE', onUpdate: 'CASCADE'
    });

    await queryInterface.addConstraint('contest_categories', {
      fields: ['category_id'], type: 'foreign key', name: 'fk_contest_categories_category_id',
      references: { table: 'categories', field: 'id' },
      onDelete: 'RESTRICT', onUpdate: 'CASCADE'
    });

    await queryInterface.addIndex('contest_categories', ['category_id'], {
      name: 'idx_contest_categories_category_id'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('contest_categories');
  }
};
