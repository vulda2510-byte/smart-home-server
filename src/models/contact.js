'use strict';
const { Model } = require('sequelize');

/**
 * CONTACT (Sprint 7, Phần 3) - một yêu cầu liên hệ gửi qua Support Center.
 *
 * QUAN HỆ VỚI FEEDBACK - hai bảng, một thuật ngữ:
 *   Feedback = ĐÁNH GIÁ trải nghiệm  -> có `rating`, không có `subject`.
 *   Contact  = YÊU CẦU cần trả lời   -> có `subject`, không có `rating`.
 * Ngoài hai cột đó, vòng đời/quyền/cách trả lời của hai module giống hệt nhau
 * và CỐ Ý dùng chung tên trạng thái, để hộp thư quản trị không có hai bộ từ
 * vựng cho cùng một việc.
 *
 * KHÁCH VÀ THÀNH VIÊN NẰM CHUNG MỘT BẢNG:
 *   user_id != null  -> thành viên; tên/email/điện thoại lấy từ tài khoản.
 *   user_id == null  -> khách; tên/email/điện thoại lưu ở guest_*.
 * Thành viên KHÔNG bao giờ được chép thông tin liên hệ vào guest_*: bản chép đó
 * sẽ lạc hậu ngay lần đầu họ đổi email.
 *
 * HAI KHÁI NIỆM XOÁ KHÁC NHAU - cố ý không gộp:
 *   withdrawn_at  người gửi TỰ RÚT trong 24 giờ. Dòng vẫn còn, admin không thấy
 *                 trong hộp thư, người gửi vẫn thấy trạng thái "Withdrawn".
 *   deleted_at    admin xoá mềm (paranoid). Không ai thấy nữa, dữ liệu vẫn giữ.
 * Vì vậy 'withdrawn' KHÔNG phải một giá trị của `status`.
 */
module.exports = (sequelize, DataTypes) => {
  class Contact extends Model {
    static associate(models) {
      Contact.belongsTo(models.User, { as: 'user', foreignKey: 'user_id' });
      Contact.belongsTo(models.User, { as: 'responder', foreignKey: 'replied_by' });
    }
  }

  Contact.STATUS = {
    NEW: 'new',
    IN_PROGRESS: 'in_progress',
    RESOLVED: 'resolved',
    ARCHIVED: 'archived',
    SPAM: 'spam'
  };

  /**
   * New -> In Progress -> Resolved -> Archived, giống hệt Feedback.
   * Spam chọn được từ BẤT KỲ trạng thái nào, và từ Spam quay lại được New khi
   * admin nhận ra mình nhầm.
   *
   * Khai báo thành DỮ LIỆU ở đây thay vì if/else trong service: thêm một bước
   * vào quy trình chỉ là sửa bảng này.
   */
  Contact.STATUS_FLOW = {
    new: ['in_progress', 'resolved', 'archived', 'spam'],
    in_progress: ['resolved', 'archived', 'spam'],
    resolved: ['archived', 'in_progress', 'spam'],
    archived: ['in_progress', 'spam'],
    spam: ['new']
  };

  // Nhãn hiển thị - một nguồn duy nhất cho cả Profile lẫn khu quản trị.
  Contact.STATUS_LABELS = {
    new: 'New',
    in_progress: 'In Progress',
    resolved: 'Resolved',
    archived: 'Archived',
    spam: 'Spam'
  };

  /**
   * Chủ đề yêu cầu. Bám đúng các lối vào mà trang About Us đã hứa với người
   * dùng ("partnerships, billing, or any inquiry requiring direct assistance"),
   * nên danh sách này không được đặt tuỳ hứng.
   *
   * Thêm chủ đề mới: sửa ở đây VÀ thêm giá trị vào ENUM bằng migration.
   */
  Contact.CATEGORIES = [
    { value: 'general_inquiry', label: 'General Inquiry' },
    { value: 'partnership', label: 'Partnership' },
    { value: 'billing', label: 'Billing & Payments' },
    { value: 'technical_support', label: 'Technical Support' },
    { value: 'media_press', label: 'Media & Press' },
    { value: 'careers', label: 'Careers' },
    { value: 'report_content', label: 'Report Content' },
    { value: 'other', label: 'Other' }
  ];

  Contact.CATEGORY_VALUES = Contact.CATEGORIES.map(c => c.value);

  // Cửa sổ rút lại, tính bằng giờ. Service đọc hằng số này chứ không viết lại
  // số 24 ở nhiều chỗ.
  Contact.WITHDRAW_WINDOW_HOURS = 24;

  Contact.init({
    /**
     * CHAR(100), KHÔNG PHẢI CHAR(36).
     *
     * users.id trong dự án này là chuỗi có tiền tố vai trò ('usr-...') chứ không
     * phải UUID trần, và bảng contacts đã được tạo với CHAR(100) từ đầu. Khai
     * CHAR(36) ở đây là sai lệch với cột thật - xem migration create-contacts.
     */
    id: {
      type: DataTypes.CHAR(100),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
      allowNull: false
    },
    // Mã phiếu người dùng đọc được: CT-YYYYMMDD-NNNNNN.
    ticket_number: {
      type: DataTypes.STRING(30),
      allowNull: false,
      unique: true
    },
    // Phải khớp CHAR(100) của users.id (FK contacts_ibfk_1).
    user_id: { type: DataTypes.CHAR(100), allowNull: true },

    // --- Thông tin liên hệ của KHÁCH (thành viên để trống) ---
    guest_name: { type: DataTypes.STRING(150), allowNull: true },
    guest_email: { type: DataTypes.STRING(255), allowNull: true },
    guest_phone: { type: DataTypes.STRING(50), allowNull: true },

    // --- Nội dung yêu cầu ---
    // `subject` là thứ phân biệt Contact với Feedback - luôn bắt buộc.
    subject: { type: DataTypes.STRING(255), allowNull: false },
    category: {
      type: DataTypes.ENUM(...Contact.CATEGORY_VALUES),
      allowNull: false,
      defaultValue: 'general_inquiry'
    },
    message: { type: DataTypes.TEXT, allowNull: false },

    status: {
      type: DataTypes.ENUM(...Object.values(Contact.STATUS)),
      allowNull: false,
      defaultValue: Contact.STATUS.NEW
    },

    // --- Ngữ cảnh gửi: yêu cầu đi từ trang nào (để lần lỗi) ---
    source_type: { type: DataTypes.STRING(50), allowNull: true },
    source_id: { type: DataTypes.STRING(100), allowNull: true },
    page_url: { type: DataTypes.STRING(500), allowNull: true },

    // --- Thông tin kỹ thuật: CHỈ khu quản trị đọc, không bao giờ lộ ra ngoài ---
    ip_address: { type: DataTypes.STRING(45), allowNull: true },
    user_agent: { type: DataTypes.STRING(500), allowNull: true },
    browser: { type: DataTypes.STRING(100), allowNull: true },
    platform: { type: DataTypes.STRING(100), allowNull: true },
    device_type: { type: DataTypes.STRING(50), allowNull: true },
    was_logged_in: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },

    // --- Ghi chú nội bộ: KHÔNG BAO GIỜ gửi xuống người dùng ---
    admin_note: { type: DataTypes.TEXT, allowNull: true },

    // --- Phản hồi của admin ---
    reply_message: { type: DataTypes.TEXT, allowNull: true },
    replied_at: { type: DataTypes.DATE, allowNull: true },
    replied_by: { type: DataTypes.CHAR(100), allowNull: true },

    // --- Người gửi tự rút lại (trong 24 giờ) ---
    withdrawn_at: { type: DataTypes.DATE, allowNull: true },

    /**
     * Trục VÒNG ĐỜI (Epic 1, Sprint B Phần 3.4) - độc lập với `status`.
     *
     * status  = quy trình xử lý phiếu (new / in_progress / resolved /
     *           archived / spam). `archived` ở đây là "đã xử lý xong và cất hồ
     *           sơ", KHÔNG phải một chặng của đường xoá.
     * lifecycle_state = còn tồn tại không (active / trash).
     *
     * Phiếu hỗ trợ KHÔNG BAO GIỜ bị xoá vĩnh viễn - xem beforePurge ở adapter.
     */
    lifecycle_state: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'active'
    },
    purge_after: { type: DataTypes.DATE, allowNull: true }
  }, {
    sequelize,
    modelName: 'Contact',
    tableName: 'contacts',
    timestamps: true,
    // Admin xoá một yêu cầu không được làm mất dữ liệu đã nhận.
    paranoid: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  /**
   * Những cột người dùng cuối KHÔNG BAO GIỜ được nhìn thấy.
   * Service dùng danh sách này khi dựng dữ liệu cho Profile, nên chỉ cần thêm
   * một cột nội bộ vào đây là nó tự động không lọt ra ngoài.
   */
  Contact.INTERNAL_ONLY_FIELDS = Object.freeze([
    'admin_note', 'ip_address', 'user_agent', 'browser', 'platform',
    'device_type', 'was_logged_in'
  ]);

  return Contact;
};
