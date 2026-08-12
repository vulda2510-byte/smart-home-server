'use strict';

/**
 * Mot dong cau hinh duy nhat. Day la nguon du lieu CHUNG cho toan bo site -
 * setting.service la noi DUY NHAT doc/ghi bang nay va ep kieu gia tri theo
 * cot `type`. minimum_value/maximum_value/allowed_values/validation_regex
 * deu co the NULL vi khong phai type nao cung can toan bo rang buoc.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('settings', {
      id: {
        type: Sequelize.CHAR(36),
        primaryKey: true,
        allowNull: false,
        defaultValue: Sequelize.UUIDV4
      },
      group_id: {
        type: Sequelize.CHAR(36),
        allowNull: false,
        references: { model: 'setting_groups', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      key: {
        type: Sequelize.STRING(150),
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
      type: {
        type: Sequelize.ENUM(
          'boolean', 'integer', 'float', 'string', 'text', 'json', 'enum',
          'url', 'email', 'color', 'percentage', 'duration', 'password',
          'cron', 'file_path'
        ),
        allowNull: false,
        defaultValue: 'string'
      },
      // Gia tri thuc te va gia tri mac dinh deu luu duoi dang TEXT, ep kieu o
      // tang service - tranh phai doi schema moi khi them type moi.
      value: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      default_value: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      minimum_value: {
        type: Sequelize.STRING(255),
        allowNull: true
      },
      maximum_value: {
        type: Sequelize.STRING(255),
        allowNull: true
      },
      allowed_values: {
        type: Sequelize.JSON,
        allowNull: true
      },
      validation_regex: {
        type: Sequelize.STRING(500),
        allowNull: true
      },
      placeholder: {
        type: Sequelize.STRING(255),
        allowNull: true
      },
      help_text: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      is_required: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      is_editable: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      is_visible: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      requires_restart: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      is_dangerous: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      is_experimental: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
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

    await queryInterface.addIndex('settings', ['group_id'], {
      name: 'idx_settings_group'
    });
    await queryInterface.addIndex('settings', ['key'], {
      name: 'idx_settings_key'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('settings');
  }
};
