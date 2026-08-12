'use strict';
const { Model } = require('sequelize');

/**
 * SUPPORT EVENT (Sprint 7, Phần 4) - một dòng lịch sử của MỘT phiếu hỗ trợ.
 *
 * Dùng CHUNG cho Feedback và Contact. Phân biệt bằng (ticket_type, ticket_id)
 * chứ không bằng hai bảng riêng: hai module có cùng vòng đời và cùng cách trả
 * lời, nên tách đôi sẽ nhân đôi mọi truy vấn timeline lẫn thống kê.
 *
 * BA KHUNG NHÌN, MỘT BẢNG:
 *   Reply History        -> event_type = 'replied'   (message giữ nội dung)
 *   Notification History -> event_type = 'notified'  (channel + recipient)
 *   Timeline             -> tất cả, trừ is_internal = true
 *
 * CHỈ GHI THÊM. Không có hàm update/destroy nào ở repository và không route nào
 * gọi tới chúng - "reply history is read-only" được bảo đảm ở tầng dữ liệu chứ
 * không chỉ bằng cách ẩn nút trên giao diện.
 */
module.exports = (sequelize, DataTypes) => {
  class SupportEvent extends Model {
    static associate(models) {
      SupportEvent.belongsTo(models.User, { as: 'actor', foreignKey: 'actor_id' });
    }
  }

  SupportEvent.TICKET_TYPES = {
    FEEDBACK: 'feedback',
    CONTACT: 'contact',
    // Sprint 8 Phần 2: Question Queue dùng lại nguyên tầng lịch sử + thông báo
    // này thay vì dựng một tầng thứ hai. Xem migration
    // add-faq-question-to-support-events.
    FAQ_QUESTION: 'faq_question'
  };

  SupportEvent.EVENTS = {
    SUBMITTED: 'submitted',
    STATUS_CHANGED: 'status_changed',
    REPLIED: 'replied',
    NOTE_ADDED: 'note_added',
    WITHDRAWN: 'withdrawn',
    NOTIFIED: 'notified'
  };

  /**
   * Sự kiện nào là NỘI BỘ (không bao giờ hiện cho người gửi).
   *
   * Khai báo thành dữ liệu ở đây thay vì rải if/else trong service: thêm một
   * loại sự kiện nội bộ mới chỉ là thêm một dòng vào đây, và mọi khung nhìn của
   * người dùng tự động che nó.
   */
  SupportEvent.INTERNAL_EVENTS = Object.freeze([SupportEvent.EVENTS.NOTE_ADDED]);

  // Nhãn hiển thị trên Timeline - một nguồn duy nhất cho Profile lẫn khu quản trị.
  SupportEvent.LABELS = {
    submitted: 'Ticket submitted',
    status_changed: 'Status changed',
    replied: 'Support replied',
    note_added: 'Internal note added',
    withdrawn: 'Withdrawn by sender',
    notified: 'Notification sent'
  };

  SupportEvent.init({
    // CHAR(100) như mọi id khác trong dự án (id có tiền tố vai trò/loại).
    id: {
      type: DataTypes.CHAR(100),
      primaryKey: true,
      allowNull: false
    },

    /**
     * Thứ tự GHI do cơ sở dữ liệu cấp - khoá sắp xếp chính của mọi khung nhìn
     * lịch sử.
     *
     * created_at KHÔNG đủ: nhiều sự kiện của cùng một thao tác rơi vào cùng một
     * mốc thời gian, và khi đó thứ tự trả về là bất kỳ - đã quan sát được cảnh
     * Reply History đảo ngược hai câu trả lời. `seq` không bao giờ hoà.
     *
     * autoIncrement + không cho phép ghi tay: giá trị luôn do MySQL sinh.
     */
    seq: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      allowNull: false,
      unique: true
    },

    ticket_type: {
      type: DataTypes.ENUM(...Object.values(SupportEvent.TICKET_TYPES)),
      allowNull: false
    },
    ticket_id: { type: DataTypes.CHAR(100), allowNull: false },

    event_type: {
      type: DataTypes.ENUM(...Object.values(SupportEvent.EVENTS)),
      allowNull: false
    },

    // NULL = hệ thống hoặc khách (khách không có tài khoản).
    actor_id: { type: DataTypes.CHAR(100), allowNull: true },

    // Nội dung: 'replied' (câu trả lời) và 'note_added' (ghi chú nội bộ).
    message: { type: DataTypes.TEXT, allowNull: true },

    // Hàng rào duy nhất giữa ghi chú nội bộ và người dùng cuối.
    is_internal: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },

    // --- Chỉ dùng cho 'status_changed' ---
    from_status: { type: DataTypes.STRING(30), allowNull: true },
    to_status: { type: DataTypes.STRING(30), allowNull: true },

    // --- Chỉ dùng cho 'notified' ---
    channel: { type: DataTypes.STRING(30), allowNull: true },
    recipient: { type: DataTypes.STRING(255), allowNull: true },
    announcement_id: { type: DataTypes.CHAR(100), allowNull: true }
  }, {
    sequelize,
    modelName: 'SupportEvent',
    tableName: 'support_events',
    // Chỉ có created_at: một dòng lịch sử không bao giờ được sửa, nên
    // updated_at sẽ luôn bằng created_at và chỉ gây hiểu nhầm.
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false
  });

  return SupportEvent;
};
