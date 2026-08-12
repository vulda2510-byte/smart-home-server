'use strict';
const { Model } = require('sequelize');

/**
 * FAQ QUESTION (Sprint 8, Phần 2) - một câu hỏi trong Question Queue.
 *
 * Câu hỏi KHÔNG BAO GIỜ tự lên trang công khai. Luồng đúng theo đề bài:
 *   Question -> Duplicate Detection -> Counter -> Top Asked -> Need Review
 *            -> Admin Decision -> Published FAQ
 * Không có nhánh nào bỏ qua bước admin quyết định.
 *
 * GỘP TRÙNG:
 *   duplicate_of = NULL  -> đây là câu ĐẠI DIỆN của nhóm; times_asked là số lần
 *                           cả nhóm được hỏi (tính cả chính nó, nên bắt đầu từ 1).
 *   duplicate_of != NULL -> đây là một bản trùng; times_asked của nó vô nghĩa,
 *                           chỉ số của đại diện mới được dùng.
 *
 * KHÁCH VÀ THÀNH VIÊN NẰM CHUNG MỘT BẢNG, đúng khuôn Feedback / Contact:
 *   user_id != null -> thành viên; tên/email lấy từ tài khoản.
 *   user_id == null -> khách; tên/email lưu ở guest_*.
 * Thành viên KHÔNG bao giờ được chép thông tin liên hệ vào guest_*.
 */
module.exports = (sequelize, DataTypes) => {
  class FaqQuestion extends Model {
    static associate(models) {
      FaqQuestion.belongsTo(models.User, { as: 'user', foreignKey: 'user_id' });
      FaqQuestion.belongsTo(models.User, { as: 'reviewer', foreignKey: 'reviewed_by' });
      // Câu đại diện của nhóm, và các bản trùng thuộc về nó.
      FaqQuestion.belongsTo(models.FaqQuestion, { as: 'primary', foreignKey: 'duplicate_of' });
      FaqQuestion.hasMany(models.FaqQuestion, { as: 'duplicates', foreignKey: 'duplicate_of' });
      FaqQuestion.belongsTo(models.FAQ, { as: 'convertedFaq', foreignKey: 'converted_faq_id' });
    }
  }

  FaqQuestion.STATUS = {
    PENDING: 'pending',
    REVIEWING: 'reviewing',
    CONVERTED: 'converted',
    RESOLVED: 'resolved',
    ARCHIVED: 'archived'
  };

  FaqQuestion.STATUS_VALUES = Object.values(FaqQuestion.STATUS);

  FaqQuestion.STATUS_LABELS = {
    pending: 'Pending',
    reviewing: 'In Review',
    converted: 'Published as FAQ',
    resolved: 'Resolved',
    archived: 'Archived'
  };

  /**
   * Luồng trạng thái, khai báo thành dữ liệu.
   *
   * 'converted' là điểm CUỐI: một câu hỏi đã thành FAQ thì mục FAQ đó mới là thứ
   * có vòng đời tiếp theo, không phải câu hỏi gốc.
   */
  FaqQuestion.STATUS_FLOW = {
    pending: ['reviewing', 'converted', 'resolved', 'archived'],
    reviewing: ['converted', 'resolved', 'archived', 'pending'],
    resolved: ['archived', 'reviewing'],
    archived: ['pending', 'reviewing'],
    converted: []
  };

  // Cửa sổ rút lại - CÙNG con số với Feedback và Contact. Đề bài nói "withdraw
  // using the existing project rules", nên đọc lại hằng số chung thay vì đặt mới.
  FaqQuestion.WITHDRAW_WINDOW_HOURS = 24;

  FaqQuestion.init({
    id: {
      type: DataTypes.CHAR(100),
      primaryKey: true,
      allowNull: false
    },
    // QN-YYYYMMDD-NNNNNN. Tiền tố riêng, không đụng FB- (Feedback) hay CT- (Contact).
    ticket_number: {
      type: DataTypes.STRING(30),
      allowNull: false,
      unique: true
    },

    title: { type: DataTypes.STRING(255), allowNull: false },
    question: { type: DataTypes.TEXT, allowNull: false },
    category: {
      type: DataTypes.STRING(100),
      allowNull: false,
      defaultValue: 'general'
    },

    user_id: { type: DataTypes.CHAR(100), allowNull: true },
    guest_name: { type: DataTypes.STRING(150), allowNull: true },
    guest_email: { type: DataTypes.STRING(255), allowNull: true },

    status: {
      type: DataTypes.ENUM(...FaqQuestion.STATUS_VALUES),
      allowNull: false,
      defaultValue: FaqQuestion.STATUS.PENDING
    },

    duplicate_of: { type: DataTypes.CHAR(100), allowNull: true },
    times_asked: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },

    /**
     * Chữ ký chuẩn hoá để phát hiện trùng.
     *
     * So khớp bằng một cột đã tính sẵn và có chỉ mục, thay vì LIKE trên TEXT ở
     * mỗi lần gửi - cách sau sẽ quét toàn bảng cho từng câu hỏi mới.
     */
    fingerprint: { type: DataTypes.STRING(191), allowNull: true },

    converted_faq_id: { type: DataTypes.CHAR(100), allowNull: true },

    // Chống spam - CHỈ khu quản trị đọc, không bao giờ lộ ra ngoài.
    ip_address: { type: DataTypes.STRING(45), allowNull: true },
    user_agent: { type: DataTypes.STRING(500), allowNull: true },

    // Ghi chú nội bộ - KHÔNG BAO GIỜ gửi xuống người dùng.
    admin_note: { type: DataTypes.TEXT, allowNull: true },

    withdrawn_at: { type: DataTypes.DATE, allowNull: true },
    reviewed_by: { type: DataTypes.CHAR(100), allowNull: true },

    /**
     * Trục VÒNG ĐỜI (Epic 1, Sprint B Phần 3.4) - độc lập với `status`.
     *
     * status = hàng chờ xử lý (pending / reviewing / converted / resolved /
     *          archived); lifecycle_state = còn tồn tại không (active / trash).
     *
     * Câu hỏi KHÔNG BAO GIỜ bị xoá vĩnh viễn: mã phiếu QN- được cấp dựa trên cả
     * dòng đã xoá mềm, và converted_faq_id là liên kết ngược từ FAQ về đây.
     */
    lifecycle_state: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'active'
    },
    purge_after: { type: DataTypes.DATE, allowNull: true }
  }, {
    sequelize,
    modelName: 'FaqQuestion',
    tableName: 'faq_questions',
    timestamps: true,
    paranoid: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  /**
   * Những cột người dùng cuối KHÔNG BAO GIỜ được nhìn thấy.
   * Service dùng danh sách này khi dựng dữ liệu cho Profile, nên thêm một cột
   * nội bộ vào đây là nó tự động không lọt ra ngoài.
   */
  FaqQuestion.INTERNAL_ONLY_FIELDS = Object.freeze([
    'admin_note', 'ip_address', 'user_agent', 'fingerprint'
  ]);

  return FaqQuestion;
};
