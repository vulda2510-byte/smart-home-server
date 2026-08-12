'use strict';

/**
 * Sprint 7, Phần 4 - bảng `support_events`.
 *
 * MỘT bảng phục vụ CẢ Feedback lẫn Contact, và cả ba thứ Phần 4 yêu cầu:
 *   - Reply History  : các dòng event_type='replied' (có `message`).
 *   - Timeline       : mọi dòng không phải nội bộ, xếp theo created_at.
 *   - Notification   : các dòng event_type='notified' (ghi kênh + người nhận).
 *
 * VÌ SAO MỘT BẢNG CHUNG, KHÔNG PHẢI feedback_replies + contact_replies:
 * hai module có cùng vòng đời, cùng cách trả lời và cùng cách thông báo. Tách
 * đôi sẽ nhân đôi repository, service và mọi truy vấn thống kê - đúng thứ đề bài
 * cấm ("No duplicate logic"). Phân biệt bằng cặp (ticket_type, ticket_id).
 *
 * VÌ SAO KHÔNG DÙNG announcements LÀM LỊCH SỬ THÔNG BÁO: announcements chỉ tồn
 * tại cho THÀNH VIÊN. Khách không có hộp thư trên web nên thư gửi cho họ sẽ
 * không để lại dấu vết nào - mà Phần D yêu cầu Notification History cho cả hai.
 * Ở đây ghi một dòng 'notified' cho MỌI lần gửi, kèm khoá tới announcement khi
 * có, nên không nhân bản dữ liệu của Announcement mà vẫn tra được đầy đủ.
 *
 * BẤT BIẾN: bảng này CHỈ GHI THÊM. Không có route nào sửa hay xoá một event -
 * đó là điều biến "replies must become read-only history" thành sự thật ở tầng
 * dữ liệu chứ không chỉ ở tầng giao diện.
 *
 * Mọi khoá ngoại trỏ users.id đều là CHAR(100) - khớp kiểu thật của cột đó.
 */

const TICKET_TYPES = ['feedback', 'contact'];
const EVENT_TYPES = [
  'submitted',        // người dùng gửi phiếu
  'status_changed',   // admin đổi trạng thái (gồm cả chuyển sang archived)
  'replied',          // admin trả lời - `message` giữ nội dung
  'note_added',       // admin lưu ghi chú NỘI BỘ - is_internal = true
  'withdrawn',        // người gửi tự rút trong 24 giờ
  'notified'          // hệ thống đã phát một thông báo / email đi
];

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('support_events', {
      id: {
        type: Sequelize.CHAR(100),
        primaryKey: true,
        allowNull: false
      },

      // --- Phiếu mà sự kiện này thuộc về ---
      // KHÔNG đặt khoá ngoại thật: cột trỏ tới HAI bảng khác nhau tuỳ
      // ticket_type, mà MySQL không có khoá ngoại đa hình. Toàn vẹn do tầng
      // service giữ (mọi lối ghi đều đi qua supportEvent.service).
      ticket_type: {
        type: Sequelize.ENUM(...TICKET_TYPES),
        allowNull: false
      },
      ticket_id: {
        type: Sequelize.CHAR(100),
        allowNull: false
      },

      event_type: {
        type: Sequelize.ENUM(...EVENT_TYPES),
        allowNull: false
      },

      /**
       * Người gây ra sự kiện. NULL nghĩa là hệ thống hoặc khách:
       *   - 'submitted' của khách  -> NULL (khách không có tài khoản)
       *   - 'notified'             -> NULL (hệ thống phát đi, không phải người)
       * ON DELETE SET NULL: xoá một tài khoản admin không được làm mất lịch sử
       * trả lời của những phiếu họ từng xử lý.
       */
      actor_id: {
        type: Sequelize.CHAR(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },

      // Nội dung: dùng cho 'replied' (câu trả lời) và 'note_added' (ghi chú).
      message: { type: Sequelize.TEXT, allowNull: true },

      /**
       * Cờ CHẶN DUY NHẤT giữa ghi chú nội bộ và người dùng cuối.
       * Truy vấn dựng Timeline cho người gửi luôn lọc is_internal = false, nên
       * thêm một loại sự kiện nội bộ mới sẽ không tự lọt ra ngoài.
       */
      is_internal: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },

      // --- Chỉ dùng cho 'status_changed' ---
      from_status: { type: Sequelize.STRING(30), allowNull: true },
      to_status: { type: Sequelize.STRING(30), allowNull: true },

      // --- Chỉ dùng cho 'notified' ---
      // website / email / website_email - đúng bộ giá trị của Announcement.CHANNELS.
      channel: { type: Sequelize.STRING(30), allowNull: true },
      // Địa chỉ thư đã gửi tới (khách), hoặc NULL khi chỉ báo trên web.
      recipient: { type: Sequelize.STRING(255), allowNull: true },
      // Khoá tới announcement đã tạo, nếu người nhận là thành viên. Không đặt
      // khoá ngoại: announcement có vòng đời riêng (hết hạn, lưu trữ) và không
      // được phép kéo theo lịch sử của phiếu.
      announcement_id: { type: Sequelize.CHAR(100), allowNull: true },

      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    // Lối đọc chính: toàn bộ sự kiện của MỘT phiếu, theo thứ tự thời gian.
    await queryInterface.addIndex('support_events', ['ticket_type', 'ticket_id', 'created_at'], {
      name: 'idx_support_events_ticket'
    });
    // Thống kê thời gian phản hồi quét theo loại sự kiện.
    await queryInterface.addIndex('support_events', ['ticket_type', 'event_type', 'created_at'], {
      name: 'idx_support_events_type_event'
    });

    // ----------------------------------------------------------------
    // Lấp lịch sử cho những phiếu ĐÃ có sẵn
    // ----------------------------------------------------------------
    // Không có bước này thì mọi phiếu cũ sẽ hiện Timeline rỗng và Reply History
    // rỗng dù chúng đã được trả lời - trang Profile sẽ nói sai với người dùng.
    //
    // UUID() của MySQL cho mỗi dòng một id riêng; tiền tố 'sve-' giữ đúng quy
    // ước id có tiền tố của dự án.
    for (const type of TICKET_TYPES) {
      const table = type === 'feedback' ? 'feedbacks' : 'contacts';

      // 1. Sự kiện 'submitted' cho MỌI phiếu cũ.
      await queryInterface.sequelize.query(`
        INSERT INTO support_events
          (id, ticket_type, ticket_id, event_type, actor_id, is_internal, created_at)
        SELECT CONCAT('sve-', UUID()), '${type}', t.id, 'submitted', t.user_id, 0, t.created_at
        FROM ${table} t
      `);

      // 2. Sự kiện 'replied' cho phiếu đã được trả lời. Thời điểm lấy từ
      //    replied_at, nếu thiếu thì lùi về updated_at để không mất dòng.
      await queryInterface.sequelize.query(`
        INSERT INTO support_events
          (id, ticket_type, ticket_id, event_type, actor_id, message, is_internal, created_at)
        SELECT CONCAT('sve-', UUID()), '${type}', t.id, 'replied', t.replied_by, t.reply_message, 0,
               COALESCE(t.replied_at, t.updated_at)
        FROM ${table} t
        WHERE t.reply_message IS NOT NULL AND t.reply_message <> ''
      `);

      // 3. Sự kiện 'withdrawn' cho phiếu người gửi đã tự rút.
      await queryInterface.sequelize.query(`
        INSERT INTO support_events
          (id, ticket_type, ticket_id, event_type, actor_id, is_internal, created_at)
        SELECT CONCAT('sve-', UUID()), '${type}', t.id, 'withdrawn', t.user_id, 0, t.withdrawn_at
        FROM ${table} t
        WHERE t.withdrawn_at IS NOT NULL
      `);
    }
  },

  async down(queryInterface) {
    await queryInterface.dropTable('support_events');
  }
};
