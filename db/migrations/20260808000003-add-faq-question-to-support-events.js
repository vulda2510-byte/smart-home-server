'use strict';

/**
 * Sprint 8, Phần 2 - cho phép `support_events` ghi cả câu hỏi FAQ.
 *
 * Bảng lịch sử dùng chung được dựng ở Sprint 7 Phần 4 với ticket_type =
 * ('feedback','contact'). Question Queue cần ĐÚNG những thứ nó đã cung cấp:
 * ghi lịch sử sự kiện, và phát thông báo qua một điểm duy nhất (thành viên nhận
 * trên web + email tuỳ chọn; khách chỉ nhận email).
 *
 * Nới ENUM thêm 'faq_question' rẻ hơn nhiều so với việc viết lại một tầng thông
 * báo thứ hai cho FAQ - và quan trọng hơn: nếu viết lại, dự án sẽ có hai nơi
 * cùng có quyền gửi thông báo, tức là mất luôn bảo đảm "không có tin nào phát
 * hai lần" mà Phần 4 đã thiết lập.
 *
 * Chỉ nới, không sửa dữ liệu: mọi dòng đang có giữ nguyên giá trị.
 */

const OLD_TYPES = ['feedback', 'contact'];
const NEW_TYPES = ['feedback', 'contact', 'faq_question'];

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('support_events', 'ticket_type', {
      type: Sequelize.ENUM(...NEW_TYPES),
      allowNull: false
    });
  },

  async down(queryInterface, Sequelize) {
    // Gỡ các dòng của FAQ trước khi thu hẹp ENUM: MySQL sẽ cắt chúng thành chuỗi
    // rỗng chứ không báo lỗi, để lại dữ liệu hỏng âm thầm.
    await queryInterface.sequelize.query(
      "DELETE FROM support_events WHERE ticket_type = 'faq_question'"
    );
    await queryInterface.changeColumn('support_events', 'ticket_type', {
      type: Sequelize.ENUM(...OLD_TYPES),
      allowNull: false
    });
  }
};
