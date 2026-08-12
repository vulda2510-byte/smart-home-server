'use strict';

/**
 * Nen tang audit cho tung lan doi gia tri setting. Sprint 9 Part 1 chi ghi
 * lai lich su - KHONG xay dung man hinh Audit Log (thuoc Part 2).
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('setting_histories', {
      id: {
        type: Sequelize.CHAR(36),
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.UUIDV4
      },
      setting_id: {
        type: Sequelize.CHAR(36),
        allowNull: false,
        references: { model: 'settings', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      old_value: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      new_value: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      changed_by: {
        type: Sequelize.CHAR(36),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      reason: {
        type: Sequelize.STRING(500),
        allowNull: true
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    await queryInterface.addIndex('setting_histories', ['setting_id', 'created_at'], {
      name: 'idx_setting_histories_setting_created'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('setting_histories');
  }
};
