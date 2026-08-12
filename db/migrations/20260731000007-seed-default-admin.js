'use strict';

const crypto = require('crypto');
const bcrypt = require('bcrypt');

// Tài khoản quản trị mặc định. Mật khẩu được băm bằng bcrypt đúng như luồng
// đăng ký, nên đăng nhập bình thường qua /login mà không cần xử lý đặc biệt.
const ADMIN_EMAIL = 'admin@jamesthew.com';
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = 'Admin@123456';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    // Idempotent: kiểm tra theo CẢ email lẫn username vì hai cột đều UNIQUE.
    // Kiểm tra cả bản ghi đã soft-delete (deleted_at) vì UNIQUE ở tầng DB vẫn
    // tính những dòng đó - bỏ qua sẽ làm migration chết khi chạy lại.
    const [existing] = await queryInterface.sequelize.query(
      'SELECT id FROM users WHERE email = :email OR username = :username LIMIT 1',
      { replacements: { email: ADMIN_EMAIL, username: ADMIN_USERNAME } }
    );

    if (existing.length > 0) return; // đã có -> không tạo trùng

    const now = new Date();
    await queryInterface.bulkInsert('users', [{
      id: crypto.randomUUID(),
      email: ADMIN_EMAIL,
      username: ADMIN_USERNAME,
      password_hash: await bcrypt.hash(ADMIN_PASSWORD, 10),
      role: 'admin',
      account_status: 'active',
      email_verified_at: now,
      created_at: now,
      updated_at: now
    }]);
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('users', { email: ADMIN_EMAIL });
  }
};
