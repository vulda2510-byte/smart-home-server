'use strict';

/**
 * Admin Control Center (Sprint 9 Part 1) - tang cao nhat cua cay cau hinh.
 *
 * Setting Category -> Setting Group -> Setting -> Setting History. Bang nay
 * chi la NHOM HIEN THI (vd: Recipes, Membership, Security...) - khong module
 * nao doc gia tri cau hinh truc tiep tu day, luon di qua setting.service.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('setting_categories', {
      id: {
        type: Sequelize.CHAR(36),
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.UUIDV4
      },
      key: {
        type: Sequelize.STRING(100),
        allowNull: false,
        unique: true
      },
      label: {
        type: Sequelize.STRING(150),
        allowNull: false
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      icon: {
        type: Sequelize.STRING(255),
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

    await queryInterface.addIndex('setting_categories', ['display_order'], {
      name: 'idx_setting_categories_order'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('setting_categories');
  }
};
