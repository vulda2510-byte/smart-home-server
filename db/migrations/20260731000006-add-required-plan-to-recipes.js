'use strict';

/**
 * Thêm cấp truy cập theo GÓI cho công thức.
 *
 * VÌ SAO CẦN CỘT MỚI:
 * `recipes.is_premium` là BOOLEAN nên chỉ diễn tả được 2 mức (miễn phí / trả
 * phí). Yêu cầu mới cần 3 mức Free - Premium - VIP, và phải mở rộng thêm gói
 * trong tương lai mà không phải sửa code.
 *
 * CÁCH LÀM:
 * `required_plan_id` trỏ thẳng vào membership_plans. NULL = ai cũng xem được.
 * Thứ tự cấp bậc suy ra từ membership_plans.price (gói đắt hơn = quyền cao hơn)
 * nên KHÔNG có bảng xếp hạng nào nằm trong code: thêm một gói mới vào
 * membership_plans là hệ thống tự hiểu, không cần migration hay sửa service.
 *
 * `is_premium` được GIỮ LẠI như một bản cache (required_plan_id IS NOT NULL) để
 * các view và truy vấn cũ không phải sửa - đúng cách codebase này đang đối xử
 * với `users.role` (cache của subscription, không phải nguồn sự thật).
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('recipes');

    if (!table.required_plan_id) {
      await queryInterface.addColumn('recipes', 'required_plan_id', {
        type: Sequelize.INTEGER,
        allowNull: true // NULL = công thức miễn phí, khách cũng xem được
      });

      await queryInterface.addConstraint('recipes', {
        fields: ['required_plan_id'],
        type: 'foreign key',
        name: 'fk_recipes_required_plan_id',
        references: { table: 'membership_plans', field: 'id' },
        onDelete: 'SET NULL', // xoá gói thì công thức trở lại miễn phí, không mất bài
        onUpdate: 'CASCADE'
      });

      await queryInterface.addIndex('recipes', ['required_plan_id'], {
        name: 'idx_recipes_required_plan_id'
      });
    }

    // Backfill: bài đang is_premium = 1 được gán vào gói TRẢ PHÍ RẺ NHẤT
    // (theo dữ liệu thật trong membership_plans, không ghi cứng tên 'Premium').
    const [paidPlans] = await queryInterface.sequelize.query(
      'SELECT id FROM membership_plans WHERE price > 0 ORDER BY price ASC, id ASC LIMIT 1'
    );

    if (paidPlans.length > 0) {
      await queryInterface.sequelize.query(
        'UPDATE recipes SET required_plan_id = :planId WHERE is_premium = 1 AND required_plan_id IS NULL',
        { replacements: { planId: paidPlans[0].id } }
      );
    }
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('recipes', 'idx_recipes_required_plan_id').catch(() => {});
    await queryInterface.removeConstraint('recipes', 'fk_recipes_required_plan_id');
    await queryInterface.removeColumn('recipes', 'required_plan_id');
  }
};
