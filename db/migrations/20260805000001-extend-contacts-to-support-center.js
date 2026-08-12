'use strict';

/**
 * Sprint 7, Phần 3 - nâng bảng `contacts` lên ngang hàng `feedbacks`.
 *
 * Bảng contacts được tạo từ Phần 1 với đúng 8 cột và KHÔNG có mã phiếu, không
 * có chống spam, không có xoá mềm. Support Center yêu cầu Contact hành xử giống
 * hệt Feedback (cùng hộp thư quản trị, cùng vòng đời, cùng cách trả lời), nên
 * thay vì dựng bảng thứ hai thì mở rộng đúng bảng đang có.
 *
 * BA THAY ĐỔI PHÁ VỠ ĐỊNH DẠNG CŨ - cố ý, và đều có bước chuyển dữ liệu:
 *
 *   1. full_name/email/phone  ->  guest_name/guest_email/guest_phone
 *      Đổi tên VÀ cho phép NULL. Lý do giống Feedback: THÀNH VIÊN không bao giờ
 *      bị hỏi lại thông tin liên hệ - tên/email/điện thoại đọc từ tài khoản.
 *      Chỉ KHÁCH mới ghi vào ba cột này. Nếu giữ NOT NULL thì mỗi lần thành
 *      viên gửi ta lại phải chép email tài khoản vào đây, và bản chép đó sẽ lạc
 *      hậu ngay khi họ đổi email.
 *
 *   2. status: pending/read/replied/closed -> new/in_progress/resolved/archived/spam
 *      Dùng CHUNG bộ trạng thái với Feedback để hộp thư quản trị chỉ có một
 *      thuật ngữ. Chuyển đổi theo đúng nghĩa cũ (xem bảng ánh xạ bên dưới).
 *
 *   3. ticket_number trở thành NOT NULL + UNIQUE.
 *      Bốn dòng đã có sẵn được cấp mã theo NGÀY TẠO của chính chúng, nên mã
 *      phiếu vẫn đọc được đúng mốc thời gian chứ không dồn hết vào ngày chạy
 *      migration.
 *
 * Mọi khoá ngoại trỏ users.id đều là CHAR(100) - khớp kiểu thật của cột đó
 * (id có tiền tố vai trò 'usr-...', không phải UUID trần). Xem chú thích cùng
 * nội dung ở migration create-contacts và create-announcements.
 */

// Trạng thái cũ -> mới. 'closed' về 'archived' chứ không về 'resolved': đóng
// một phiếu không đồng nghĩa với đã giải quyết nó.
const STATUS_MAP = {
  pending: 'new',
  read: 'in_progress',
  replied: 'resolved',
  closed: 'archived'
};

const OLD_STATUSES = ['pending', 'read', 'replied', 'closed'];
const NEW_STATUSES = ['new', 'in_progress', 'resolved', 'archived', 'spam'];

const CATEGORIES = [
  'general_inquiry', 'partnership', 'billing', 'technical_support',
  'media_press', 'careers', 'report_content', 'other'
];

module.exports = {
  async up(queryInterface, Sequelize) {
    const { sequelize } = queryInterface;

    // ----------------------------------------------------------------
    // 1. Thông tin liên hệ của KHÁCH: đổi tên + cho phép NULL
    // ----------------------------------------------------------------
    await queryInterface.renameColumn('contacts', 'full_name', 'guest_name');
    await queryInterface.renameColumn('contacts', 'email', 'guest_email');
    await queryInterface.renameColumn('contacts', 'phone', 'guest_phone');

    await queryInterface.changeColumn('contacts', 'guest_name', {
      type: Sequelize.STRING(150), allowNull: true
    });
    await queryInterface.changeColumn('contacts', 'guest_email', {
      type: Sequelize.STRING(255), allowNull: true
    });
    await queryInterface.changeColumn('contacts', 'guest_phone', {
      type: Sequelize.STRING(50), allowNull: true
    });

    // Chủ đề là thứ phân biệt Contact với Feedback (Feedback có `rating`), nên
    // nó bắt buộc phải có.
    await queryInterface.changeColumn('contacts', 'subject', {
      type: Sequelize.STRING(255), allowNull: false
    });

    // ----------------------------------------------------------------
    // 2. Mã phiếu - thêm dạng NULL trước, lấp dữ liệu, rồi mới siết
    // ----------------------------------------------------------------
    await queryInterface.addColumn('contacts', 'ticket_number', {
      type: Sequelize.STRING(30), allowNull: true
    });

    /**
     * Cấp mã cho các dòng đã tồn tại: CT-<ngày tạo>-<số thứ tự trong ngày đó>.
     *
     * Đánh số bằng biến phiên MySQL thay vì ROW_NUMBER() để chạy được trên cả
     * MySQL 5.7 (chưa có hàm cửa sổ). Sắp theo (ngày, created_at, id) nên kết
     * quả không phụ thuộc thứ tự đọc của storage engine.
     */
    await sequelize.query(`
      UPDATE contacts c
      JOIN (
        SELECT t.id,
               CONCAT(
                 'CT-', DATE_FORMAT(t.created_at, '%Y%m%d'), '-',
                 LPAD(
                   @seq := IF(@day = DATE(t.created_at), @seq + 1, 1), 6, '0'
                 )
               ) AS ticket,
               @day := DATE(t.created_at) AS d
        FROM (
          SELECT id, created_at FROM contacts ORDER BY DATE(created_at), created_at, id
        ) t
        CROSS JOIN (SELECT @seq := 0, @day := NULL) vars
      ) g ON g.id = c.id
      SET c.ticket_number = g.ticket
    `);

    await queryInterface.changeColumn('contacts', 'ticket_number', {
      type: Sequelize.STRING(30), allowNull: false
    });
    await queryInterface.addConstraint('contacts', {
      fields: ['ticket_number'],
      type: 'unique',
      name: 'uq_contacts_ticket_number'
    });

    // ----------------------------------------------------------------
    // 3. Trạng thái - nới ENUM, chuyển dữ liệu, rồi thu hẹp
    // ----------------------------------------------------------------
    // Bước nới là BẮT BUỘC: đổi thẳng sang bộ mới sẽ khiến MySQL cắt bốn giá
    // trị cũ thành chuỗi rỗng TRƯỚC khi kịp chạy UPDATE.
    await queryInterface.changeColumn('contacts', 'status', {
      type: Sequelize.ENUM(...OLD_STATUSES, ...NEW_STATUSES),
      allowNull: false,
      defaultValue: 'pending'
    });

    for (const [oldValue, newValue] of Object.entries(STATUS_MAP)) {
      await sequelize.query(
        'UPDATE contacts SET status = ? WHERE status = ?',
        { replacements: [newValue, oldValue] }
      );
    }

    await queryInterface.changeColumn('contacts', 'status', {
      type: Sequelize.ENUM(...NEW_STATUSES),
      allowNull: false,
      defaultValue: 'new'
    });

    // ----------------------------------------------------------------
    // 4. Phân loại yêu cầu
    // ----------------------------------------------------------------
    await queryInterface.addColumn('contacts', 'category', {
      type: Sequelize.ENUM(...CATEGORIES),
      allowNull: false,
      defaultValue: 'general_inquiry'
    });

    // ----------------------------------------------------------------
    // 5. Ngữ cảnh gửi
    // ----------------------------------------------------------------
    await queryInterface.addColumn('contacts', 'source_type', {
      type: Sequelize.STRING(50), allowNull: true
    });
    await queryInterface.addColumn('contacts', 'source_id', {
      type: Sequelize.STRING(100), allowNull: true
    });
    await queryInterface.addColumn('contacts', 'page_url', {
      type: Sequelize.STRING(500), allowNull: true
    });

    // ----------------------------------------------------------------
    // 6. Thông tin kỹ thuật - CHỈ khu quản trị đọc
    // ----------------------------------------------------------------
    await queryInterface.addColumn('contacts', 'ip_address', {
      type: Sequelize.STRING(45), allowNull: true
    });
    await queryInterface.addColumn('contacts', 'user_agent', {
      type: Sequelize.STRING(500), allowNull: true
    });
    await queryInterface.addColumn('contacts', 'browser', {
      type: Sequelize.STRING(100), allowNull: true
    });
    await queryInterface.addColumn('contacts', 'platform', {
      type: Sequelize.STRING(100), allowNull: true
    });
    await queryInterface.addColumn('contacts', 'device_type', {
      type: Sequelize.STRING(50), allowNull: true
    });
    await queryInterface.addColumn('contacts', 'was_logged_in', {
      type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false
    });

    // Bốn dòng cũ có user_id thì đúng là do thành viên gửi - đánh dấu lại cho
    // khớp, nếu không thẻ "Guest / Signed in" ở khu quản trị sẽ nói sai.
    await sequelize.query(
      'UPDATE contacts SET was_logged_in = TRUE WHERE user_id IS NOT NULL'
    );

    // ----------------------------------------------------------------
    // 7. Ghi chú nội bộ + phản hồi của admin
    // ----------------------------------------------------------------
    await queryInterface.addColumn('contacts', 'admin_note', {
      type: Sequelize.TEXT, allowNull: true
    });
    await queryInterface.addColumn('contacts', 'reply_message', {
      type: Sequelize.TEXT, allowNull: true
    });
    await queryInterface.addColumn('contacts', 'replied_at', {
      type: Sequelize.DATE, allowNull: true
    });
    await queryInterface.addColumn('contacts', 'replied_by', {
      // CHAR(100) để khớp CHÍNH XÁC users.id - cùng lý do với contacts.user_id.
      type: Sequelize.CHAR(100),
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL'
    });

    // ----------------------------------------------------------------
    // 8. Người gửi tự rút lại + xoá mềm
    // ----------------------------------------------------------------
    await queryInterface.addColumn('contacts', 'withdrawn_at', {
      type: Sequelize.DATE, allowNull: true
    });
    await queryInterface.addColumn('contacts', 'deleted_at', {
      type: Sequelize.DATE, allowNull: true
    });

    // ----------------------------------------------------------------
    // 9. Chỉ mục - đúng bốn lối truy cập của module
    // ----------------------------------------------------------------
    await queryInterface.addIndex('contacts', ['status', 'created_at'], {
      name: 'idx_contacts_status_created'
    });
    await queryInterface.addIndex('contacts', ['user_id', 'created_at'], {
      name: 'idx_contacts_user_created'
    });
    await queryInterface.addIndex('contacts', ['category'], {
      name: 'idx_contacts_category'
    });
    // Chặn spam theo IP đọc đúng cặp cột này.
    await queryInterface.addIndex('contacts', ['ip_address', 'created_at'], {
      name: 'idx_contacts_ip_created'
    });
  },

  async down(queryInterface, Sequelize) {
    const { sequelize } = queryInterface;

    await queryInterface.removeIndex('contacts', 'idx_contacts_ip_created').catch(() => {});
    await queryInterface.removeIndex('contacts', 'idx_contacts_category').catch(() => {});
    await queryInterface.removeIndex('contacts', 'idx_contacts_user_created').catch(() => {});
    await queryInterface.removeIndex('contacts', 'idx_contacts_status_created').catch(() => {});

    for (const column of [
      'deleted_at', 'withdrawn_at', 'replied_by', 'replied_at', 'reply_message',
      'admin_note', 'was_logged_in', 'device_type', 'platform', 'browser',
      'user_agent', 'ip_address', 'page_url', 'source_id', 'source_type',
      'category'
    ]) {
      await queryInterface.removeColumn('contacts', column);
    }

    // Trạng thái: nới rồi ánh xạ ngược rồi thu hẹp - đối xứng với chiều lên.
    await queryInterface.changeColumn('contacts', 'status', {
      type: Sequelize.ENUM(...OLD_STATUSES, ...NEW_STATUSES),
      allowNull: false,
      defaultValue: 'new'
    });
    for (const [oldValue, newValue] of Object.entries(STATUS_MAP)) {
      await sequelize.query(
        'UPDATE contacts SET status = ? WHERE status = ?',
        { replacements: [oldValue, newValue] }
      );
    }
    // 'spam' không có tương ứng ở bộ cũ - gom về 'closed' để không mất dòng.
    await sequelize.query("UPDATE contacts SET status = 'closed' WHERE status = 'spam'");
    await queryInterface.changeColumn('contacts', 'status', {
      type: Sequelize.ENUM(...OLD_STATUSES),
      allowNull: false,
      defaultValue: 'pending'
    });

    await queryInterface.removeConstraint('contacts', 'uq_contacts_ticket_number');
    await queryInterface.removeColumn('contacts', 'ticket_number');

    // Khôi phục NOT NULL: lấp chỗ trống trước, nếu không bước siết sẽ hỏng với
    // các dòng do thành viên gửi (ba cột này để NULL).
    await sequelize.query(
      "UPDATE contacts SET guest_name = COALESCE(guest_name, 'Unknown'), "
      + "guest_email = COALESCE(guest_email, 'unknown@example.com')"
    );
    await queryInterface.renameColumn('contacts', 'guest_name', 'full_name');
    await queryInterface.renameColumn('contacts', 'guest_email', 'email');
    await queryInterface.renameColumn('contacts', 'guest_phone', 'phone');
    await queryInterface.changeColumn('contacts', 'full_name', {
      type: Sequelize.STRING(255), allowNull: false
    });
    await queryInterface.changeColumn('contacts', 'email', {
      type: Sequelize.STRING(255), allowNull: false
    });
  }
};
