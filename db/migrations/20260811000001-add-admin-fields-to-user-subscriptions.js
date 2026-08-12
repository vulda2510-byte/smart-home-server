'use strict';

/**
 * Sprint 10 Part 1 - Membership Admin Center.
 *
 * `is_renewal` ghi lai CHINH XAC dieu ma membership.service.activateFromSession
 * da tinh tu truoc (bien `renewed` dung de chon cau thong bao "Subscription
 * renewed" vs "Membership upgraded") nhung chua bao gio duoc luu xuong DB. Khong
 * co cot nay thi KPI "Renewals" (Sprint 10) khong the phan biet mot dong
 * user_subscriptions moi la GIA HAN (mua lai dung goi cu) hay NANG/HA CAP (doi
 * sang goi khac) chi bang cach doc lai bang - phai suy luan lai moi lan doc, ton
 * kem va de sai khi bang lon len.
 *
 * Index them cho cac truy van KPI/bang quan tri moi (loc theo status, plan_id,
 * khoang ngay created_at/cancelled_at) - bang nay truoc gio chi duoc doc theo
 * user_id (da co index tu migration tao bang).
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('user_subscriptions', 'is_renewal', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });

    await queryInterface.addIndex('user_subscriptions', ['status'], {
      name: 'idx_user_subscriptions_status'
    });
    await queryInterface.addIndex('user_subscriptions', ['plan_id'], {
      name: 'idx_user_subscriptions_plan_id'
    });
    await queryInterface.addIndex('user_subscriptions', ['created_at'], {
      name: 'idx_user_subscriptions_created_at'
    });
    await queryInterface.addIndex('user_subscriptions', ['cancelled_at'], {
      name: 'idx_user_subscriptions_cancelled_at'
    });
    await queryInterface.addIndex('user_subscriptions', ['end_date'], {
      name: 'idx_user_subscriptions_end_date'
    });
  },

  async down(queryInterface) {
    /**
     * Bỏ chỉ mục theo kiểu KHOAN DUNG.
     *
     * `idx_user_subscriptions_plan_id` nằm trên cột plan_id - cột đang có khoá
     * ngoại trỏ tới membership_plans. MySQL BẮT BUỘC mỗi khoá ngoại phải có một
     * chỉ mục đỡ; khi migration này tạo chỉ mục trên plan_id, MySQL lấy luôn nó
     * làm chỉ mục đỡ cho khoá ngoại và bỏ cái tự sinh. Vì thế lúc quay lui,
     * lệnh bỏ nó chết với "Cannot drop index ... needed in a foreign key
     * constraint" và cả chuỗi db:migrate:undo:all dừng tại đây.
     *
     * Không gỡ khoá ngoại rồi dựng lại: quay lui một migration CHỈ THÊM CỘT
     * không được phép đụng vào ràng buộc mà nó chưa bao giờ tạo ra. Để MySQL
     * giữ chỉ mục đó là kết quả đúng - và cũng là lý do dùng .catch() thay vì
     * xoá dòng, để chỉ mục vẫn được dọn trên những cơ sở dữ liệu không vướng.
     *
     * Cùng quy ước .catch(() => {}) mà 20260812000001 đang dùng cho addIndex.
     */
    for (const name of [
      'idx_user_subscriptions_end_date',
      'idx_user_subscriptions_cancelled_at',
      'idx_user_subscriptions_created_at',
      'idx_user_subscriptions_plan_id',
      'idx_user_subscriptions_status'
    ]) {
      await queryInterface.removeIndex('user_subscriptions', name).catch(() => {});
    }
    await queryInterface.removeColumn('user_subscriptions', 'is_renewal');
  }
};
