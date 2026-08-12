'use strict';

/**
 * Nhom con trong mot Category (vd Category "Recipes" co the co nhieu Group
 * trong tuong lai). Sprint 9 Part 1 chi tao cau truc, moi Category hien co
 * dung mot Group mac dinh - xem migration seed.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('setting_groups', {
      id: {
        type: Sequelize.CHAR(36),
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.UUIDV4
      },
      category_id: {
        type: Sequelize.CHAR(36),
        allowNull: false,
        references: { model: 'setting_categories', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      key: {
        type: Sequelize.STRING(100),
        allowNull: false
      },
      label: {
        type: Sequelize.STRING(150),
        allowNull: false
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      display_order: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    await queryInterface.addIndex('setting_groups', ['category_id', 'key'], {
      name: 'uniq_setting_groups_category_key',
      unique: true
    });
    await queryInterface.addIndex('setting_groups', ['category_id', 'display_order'], {
      name: 'idx_setting_groups_order'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('setting_groups');
  }
};
