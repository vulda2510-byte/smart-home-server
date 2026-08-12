'use strict';

/**
 * Epic 1 - Sprint B Phần 3.6: gắn trục VÒNG ĐỜI vào `membership_plans`.
 *
 * CHỈ MỘT BẢNG. Kiểm toán cho thấy `user_subscriptions` KHÔNG có một lối xoá /
 * lưu trữ / khôi phục nào: cả module chỉ có cancelSubscriptionByAdmin (đổi
 * status) và manualRenewSubscription. Không có `.destroy()` nào trên
 * UserSubscription trong toàn bộ mã nguồn. Thêm cột vòng đời cho một quy trình
 * chưa từng tồn tại là dựng schema chết, nên không thêm.
 *
 * KHÔNG THÊM `publication_state`: Membership không có quy trình xuất bản.
 * `visibility` (published / hidden / internal) là mức HIỂN THỊ của gói trên
 * trang bán hàng, và adapter dịch nó khi cần ghi sự kiện - không cột nào bị
 * thêm hay đổi nghĩa.
 *
 * VÌ SAO GÓI ĐI TỚI 'archived' CHỨ KHÔNG PHẢI 'trash':
 * Đề bài Phần 3.6 nói rõ "Plan Archived != Lifecycle Trash". Điều đó trùng khớp
 * với chính cơ sở dữ liệu:
 *   - user_subscriptions.plan_id -> membership_plans ON DELETE RESTRICT: MySQL
 *     TỪ CHỐI xoá cứng một gói còn bất kỳ thuê bao nào, kể cả thuê bao đã huỷ.
 *   - recipes.required_plan_id -> ON DELETE SET NULL: xoá cứng một gói sẽ âm
 *     thầm biến mọi công thức thu phí của gói đó thành miễn phí.
 * Nên gói dừng ở 'archived' - đúng hành vi đang chạy hôm nay (archivePlan là
 * xoá mềm, restorePlan là khôi phục), chỉ khác là nay có nhật ký.
 */

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('membership_plans');

    if (!columns.lifecycle_state) {
      await queryInterface.addColumn('membership_plans', 'lifecycle_state', {
        type: Sequelize.STRING(30),
        allowNull: false,
        defaultValue: 'active'
      });
    }

    /**
     * Luôn NULL với module này - gói không bao giờ bị xoá vĩnh viễn. Vẫn thêm
     * để mọi module trên nền tảng có cùng hình dạng cột và Trash Center
     * (Sprint F) không phải viết một nhánh riêng.
     */
    if (!columns.purge_after) {
      await queryInterface.addColumn('membership_plans', 'purge_after', {
        type: Sequelize.DATE,
        allowNull: true
      });
    }

    await queryInterface.addIndex('membership_plans', ['lifecycle_state'], {
      name: 'idx_membership_plans_lifecycle_state'
    }).catch(() => {});

    /**
     * Lấp trạng thái cho dữ liệu đang có.
     *
     * Gói đã xoá mềm = gói ĐÃ LƯU TRỮ theo đúng nghĩa nghiệp vụ hiện hành
     * (archivePlan gọi destroy), nên nó nhận 'archived' chứ KHÔNG phải 'trash'.
     */
    await queryInterface.sequelize.query(
      "UPDATE membership_plans SET lifecycle_state = 'archived' WHERE deleted_at IS NOT NULL"
    );
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('membership_plans', 'idx_membership_plans_lifecycle_state').catch(() => {});
    await queryInterface.removeColumn('membership_plans', 'purge_after').catch(() => {});
    await queryInterface.removeColumn('membership_plans', 'lifecycle_state').catch(() => {});
  }
};
