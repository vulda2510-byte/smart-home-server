'use strict';

/**
 * Sprint 9 Part 2 - 4 cai tien kien truc bat buoc truoc khi seed setting that:
 *
 * - priority: thu tu sap xep on dinh, KHONG duoc dua vao id/created_at. Thay
 *   the display_order lam khoa sap xep chinh cho Setting (Category/Group van
 *   giu display_order rieng, khong thuoc pham vi "every Setting").
 * - allow_environment_override + environment_key: cho phep gia tri that (vd
 *   JWT_SECRET, SMTP_PASSWORD) nam ngoai DB, lay tu process.env khi bat.
 * - is_internal: setting nhay cam (secret) khong bao gio lo gia tri that qua
 *   UI/API doc - chi hien "********".
 * - scope: cho cac module tuong lai loc theo pham vi (global, membership,
 *   recipe, contest...) ma khong can sua schema.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('settings', 'priority', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0
    });
    await queryInterface.addColumn('settings', 'allow_environment_override', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
    await queryInterface.addColumn('settings', 'environment_key', {
      type: Sequelize.STRING(150),
      allowNull: true
    });
    await queryInterface.addColumn('settings', 'is_internal', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
    await queryInterface.addColumn('settings', 'scope', {
      type: Sequelize.STRING(100),
      allowNull: false,
      defaultValue: 'global'
    });

    await queryInterface.addIndex('settings', ['scope', 'priority'], {
      name: 'idx_settings_scope_priority'
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('settings', 'idx_settings_scope_priority').catch(() => {});
    await queryInterface.removeColumn('settings', 'scope');
    await queryInterface.removeColumn('settings', 'is_internal');
    await queryInterface.removeColumn('settings', 'environment_key');
    await queryInterface.removeColumn('settings', 'allow_environment_override');
    await queryInterface.removeColumn('settings', 'priority');
  }
};
