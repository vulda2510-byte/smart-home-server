'use strict';

/**
 * Sửa collation cho bốn bảng của Membership Plans (Sprint 10 Part 3).
 *
 * MySQL 8 tạo bảng mới bằng utf8mb4_0900_ai_ci, còn users/membership_plans của
 * dự án dùng utf8mb4_unicode_ci. Khi JOIN hai bên (lịch sử sửa gói JOIN users
 * để lấy tên người thao tác) MySQL báo lỗi "Illegal mix of collations" và câu
 * lệnh hỏng hoàn toàn.
 *
 * Migration trước đã được vá để tạo đúng ngay từ đầu; file này dành cho các
 * database ĐÃ chạy bản cũ. Chạy lại nhiều lần đều vô hại.
 */

const TABLES = [
    'membership_plan_benefits',
    'membership_features',
    'membership_plan_features',
    'membership_plan_histories'
];

module.exports = {
    async up(queryInterface) {
        // Tắt kiểm tra khoá ngoại trong lúc chuyển: membership_plan_features
        // tham chiếu membership_features, mà MySQL không cho đổi collation của
        // một cột đang nằm trong ràng buộc khoá ngoại còn hiệu lực.
        await queryInterface.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
        try {
            for (const table of TABLES) {
                await queryInterface.sequelize.query(
                    `ALTER TABLE \`${table}\` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
                );
            }
        } finally {
            await queryInterface.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
        }
    },

    // Không quay ngược: trả về collation cũ chỉ làm lỗi JOIN quay lại.
    async down() {}
};
