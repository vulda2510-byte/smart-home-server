'use strict';

/**
 * Epic 1 - Sprint B Phần 3.6, SỬA LỖI THẬT phát hiện lúc kiểm chứng.
 *
 * TRIỆU CHỨNG: lưu trữ hoặc khôi phục một gói thành viên chết với
 *   ER_DATA_TOO_LONG: Data too long for column 'changed_by' at row 1
 *
 * NGUYÊN NHÂN: `membership_plan_histories.changed_by` khai báo CHAR(36) - kiểu
 * của UUID trần - trong khi `users.id` của dự án là CHAR(100) và mang tiền tố
 * vai trò ('usr-...'), thực tế dài 40 ký tự. Mọi lần ghi lịch sử kèm id quản
 * trị viên THẬT đều vượt quá 36 ký tự và bị MySQL từ chối.
 *
 * Đây KHÔNG phải lỗi do Sprint 3.6 gây ra: archivePlan cũ cũng truyền đúng giá
 * trị đó vào cùng lời gọi recordHistory. Lỗi chỉ chưa lộ ra vì luồng lưu trữ
 * gói chưa được chạy thật với một id quản trị viên thật.
 *
 * Bản báo cáo hồi quy cuối của dự án đã xếp nhóm cột CHAR(36) trỏ users.id vào
 * diện "tiềm ẩn, chưa kích hoạt". Với cột này thì nó KHÔNG còn tiềm ẩn - nó
 * chặn đứng một thao tác quản trị.
 *
 * Cột không có khoá ngoại (khác setting_histories.changed_by cùng khuôn), nên
 * nới rộng là thao tác an toàn: không phải gỡ ràng buộc nào, và dữ liệu đang có
 * đều ngắn hơn giới hạn mới.
 */

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('membership_plan_histories', 'changed_by', {
      type: Sequelize.CHAR(100),
      allowNull: true
    });
  },

  async down(queryInterface, Sequelize) {
    /**
     * Thu hẹp lại CHAR(36) có thể CẮT CỤT dữ liệu đang có, nên chỉ quay lui khi
     * mọi giá trị hiện tại còn vừa. Nếu không, giữ nguyên cột rộng: một lần
     * rollback không được phép làm hỏng lịch sử.
     */
    const [rows] = await queryInterface.sequelize.query(
      'SELECT COUNT(*) AS c FROM membership_plan_histories WHERE CHAR_LENGTH(changed_by) > 36'
    );
    if (Number(rows[0].c) > 0) return;

    await queryInterface.changeColumn('membership_plan_histories', 'changed_by', {
      type: Sequelize.CHAR(36),
      allowNull: true
    });
  }
};
