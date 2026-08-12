'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('membership_plans');

    // Dòng mô tả ngắn hiển thị dưới giá trên thẻ gói. Trước đây được viết cứng
    // trong membership.ejs nên sửa nội dung phải sửa code.
    if (!table.description) {
      await queryInterface.addColumn('membership_plans', 'description', {
        type: Sequelize.STRING(255),
        allowNull: true
      });
    }

    // Giữ nguyên đúng nội dung đang hiển thị trên giao diện hiện tại.
    const descriptions = {
      Free: 'Basic access to public recipes',
      Premium: 'For aspiring home chefs',
      VIP: 'For passionate food creators'
    };

    for (const [name, description] of Object.entries(descriptions)) {
      await queryInterface.sequelize.query(
        'UPDATE membership_plans SET description = :description WHERE name = :name AND description IS NULL',
        { replacements: { description, name } }
      );
    }
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('membership_plans', 'description');
  }
};
