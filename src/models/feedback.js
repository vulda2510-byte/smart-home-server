'use strict';
const { Model } = require('sequelize');

/**
 * FEEDBACK (Sprint 7, Phần 2) - một lượt góp ý gửi qua Support Center.
 *
 * Toàn bộ danh sách hợp lệ (status / category) khai báo ở đây và được
 * validator, service lẫn view dùng lại - không nơi nào viết tay chuỗi
 * 'in_progress' hay 'bug_report' lần thứ hai.
 *
 * KHÁCH VÀ THÀNH VIÊN NẰM CHUNG MỘT BẢNG:
 *   user_id != null  -> thành viên; tên/email/điện thoại lấy từ tài khoản.
 *   user_id == null  -> khách; tên/email/điện thoại lưu ở guest_*.
 * Tách hai bảng sẽ khiến hộp thư quản trị phải hợp nhất hai nguồn ở mọi truy
 * vấn, mọi bộ lọc và mọi lần phân trang.
 *
 * HAI KHÁI NIỆM XOÁ KHÁC NHAU - cố ý không gộp:
 *   withdrawn_at  người dùng TỰ RÚT trong 24 giờ. Dòng vẫn còn, admin không
 *                 thấy trong hộp thư, người gửi vẫn thấy trạng thái "Withdrawn".
 *   deleted_at    admin xoá mềm (paranoid). Không ai thấy nữa, dữ liệu vẫn giữ.
 * Vì vậy 'withdrawn' KHÔNG phải một giá trị của `status`: nó độc lập với luồng
 * New -> In Progress -> Resolved -> Archived mà admin điều khiển.
 */
module.exports = (sequelize, DataTypes) => {
  class Feedback extends Model {
    static associate(models) {
      Feedback.belongsTo(models.User, { as: 'user', foreignKey: 'user_id' });
      Feedback.belongsTo(models.User, { as: 'responder', foreignKey: 'replied_by' });
    }
  }

  Feedback.STATUS = {
    NEW: 'new',
    IN_PROGRESS: 'in_progress',
    RESOLVED: 'resolved',
    ARCHIVED: 'archived',
    SPAM: 'spam'
  };

  /**
   * Luồng trạng thái theo đề bài: New -> In Progress -> Resolved -> Archived.
   * Spam chọn được từ BẤT KỲ trạng thái nào (đề bài: "Spam may be selected
   * directly"), và từ Spam quay lại được New khi admin nhận ra mình nhầm.
   *
   * Khai báo thành dữ liệu ở đây thay vì viết if/else trong service, để thêm
   * một bước vào quy trình chỉ là sửa bảng này.
   */
  Feedback.STATUS_FLOW = {
    new: ['in_progress', 'resolved', 'archived', 'spam'],
    in_progress: ['resolved', 'archived', 'spam'],
    resolved: ['archived', 'in_progress', 'spam'],
    archived: ['in_progress', 'spam'],
    spam: ['new']
  };

  // Nhãn hiển thị - một nguồn duy nhất cho cả Profile lẫn khu quản trị.
  Feedback.STATUS_LABELS = {
    new: 'New',
    in_progress: 'In Progress',
    resolved: 'Resolved',
    archived: 'Archived',
    spam: 'Spam'
  };

  /**
   * Danh mục góp ý. Giữ dạng danh sách value/label để trang công khai, bộ lọc
   * quản trị và thống kê dùng chung đúng một bộ - thêm danh mục mới chỉ sửa ở
   * đây (và thêm giá trị vào ENUM bằng migration).
   */
  Feedback.CATEGORIES = [
    { value: 'bug_report', label: 'Bug Report' },
    { value: 'ui_ux', label: 'UI / UX' },
    { value: 'recipe_content', label: 'Recipe Content' },
    { value: 'contest', label: 'Contest' },
    { value: 'membership', label: 'Membership' },
    { value: 'performance', label: 'Performance' },
    { value: 'suggestion', label: 'Suggestion' },
    { value: 'other', label: 'Other' }
  ];

  Feedback.CATEGORY_VALUES = Feedback.CATEGORIES.map(c => c.value);

  // Cửa sổ rút lại góp ý, tính bằng giờ. Service đọc hằng số này chứ không
  // viết lại số 24 ở nhiều chỗ.
  Feedback.WITHDRAW_WINDOW_HOURS = 24;

  Feedback.init({
    // STRING(100) như mọi bảng khác trong dự án: users.id là chuỗi có tiền tố
    // vai trò ('usr-...', 40 ký tự) chứ không phải UUID trần, nên khoá ngoại
    // trỏ tới nó không thể là CHAR(36).
    id: {
      type: DataTypes.STRING(100),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
      allowNull: false
    },
    // Mã phiếu người dùng đọc được: FB-YYYYMMDD-NNNNNN.
    ticket_number: {
      type: DataTypes.STRING(30),
      allowNull: false,
      unique: true
    },
    user_id: { type: DataTypes.STRING(100), allowNull: true },

    // --- Thông tin liên hệ của KHÁCH (thành viên để trống) ---
    guest_name: { type: DataTypes.STRING(150), allowNull: true },
    guest_email: { type: DataTypes.STRING(255), allowNull: true },
    guest_phone: { type: DataTypes.STRING(50), allowNull: true },

    // --- Nội dung góp ý ---
    rating: {
      type: DataTypes.INTEGER,
      allowNull: false,
      validate: { min: 1, max: 5 }
    },
    category: {
      type: DataTypes.ENUM(...Feedback.CATEGORY_VALUES),
      allowNull: false,
      defaultValue: 'other'
    },
    message: { type: DataTypes.TEXT, allowNull: false },

    status: {
      type: DataTypes.ENUM(...Object.values(Feedback.STATUS)),
      allowNull: false,
      defaultValue: Feedback.STATUS.NEW
    },

    // --- Ngữ cảnh gửi: góp ý đi từ trang nào (để lần lỗi) ---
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
    replied_by: { type: DataTypes.STRING(100), allowNull: true },

    // --- Người dùng tự rút lại (trong 24 giờ) ---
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
    modelName: 'Feedback',
    tableName: 'feedbacks',
    timestamps: true,
    // Admin xoá một góp ý không được làm mất dữ liệu đã nhận.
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
  Feedback.INTERNAL_ONLY_FIELDS = Object.freeze([
    'admin_note', 'ip_address', 'user_agent', 'browser', 'platform',
    'device_type', 'was_logged_in'
  ]);

  return Feedback;
};
