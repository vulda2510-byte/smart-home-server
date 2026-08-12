'use strict';
const { Model } = require('sequelize');

/**
 * FAQ (Sprint 8, Phần 2) - một mục hỏi-đáp đã được biên tập của Help Center.
 *
 * QUAN HỆ VỚI CÁC MODULE KHÁC - ba thứ khác nhau, cố ý không gộp:
 *   Rule      giải thích CHÍNH SÁCH ("bạn phải làm gì").
 *   FAQ       giải thích THẮC MẮC THƯỜNG GẶP ("vì sao/làm thế nào").
 *   Support   xử lý việc RIÊNG của từng người (Feedback / Contact).
 * FAQ chỉ giữ `related_rule_type` để trỏ sang nhóm quy định liên quan - nội dung
 * quy định KHÔNG bao giờ được chép sang đây.
 *
 * FAQ ĐẾN TỪ HAI ĐƯỜNG, cùng một bảng:
 *   - admin tự soạn;
 *   - hệ thống tự tạo bản nháp khi một câu hỏi trong Question Queue chạm ngưỡng
 *     (source_question_id giữ dấu vết về câu hỏi gốc).
 *
 * HELPFUL THAY CHO RATING: chỉ còn Yes/No. Hai con số đếm nằm ngay trên dòng để
 * trang công khai không phải COUNT() bảng phiếu ở mọi mục; bảng
 * faq_helpful_votes chỉ dùng để chặn bầu trùng.
 */
module.exports = (sequelize, DataTypes) => {
  class FAQ extends Model {
    static associate(models) {
      FAQ.belongsTo(models.User, { foreignKey: 'author_id', as: 'author' });
      FAQ.belongsTo(models.User, { foreignKey: 'updated_by', as: 'editor' });
      FAQ.hasMany(models.FaqHelpfulVote, { foreignKey: 'faq_id', as: 'votes' });
    }

    /**
     * Tỷ lệ hữu ích, làm tròn tới số nguyên.
     *
     * Tính ở MODEL để trang công khai, khu quản trị và thống kê dùng chung đúng
     * một công thức. Chưa có phiếu nào thì trả null chứ KHÔNG trả 0: "0% hữu
     * ích" và "chưa ai đánh giá" là hai điều hoàn toàn khác nhau.
     */
    get helpfulPercentage() {
      const yes = Number(this.helpful_count) || 0;
      const no = Number(this.not_helpful_count) || 0;
      const total = yes + no;
      if (!total) return null;
      return Math.round((yes / total) * 100);
    }
  }

  FAQ.STATUS = {
    DRAFT: 'draft',
    PUBLISHED: 'published',
    HIDDEN: 'hidden',
    ARCHIVED: 'archived'
  };

  FAQ.STATUS_VALUES = Object.values(FAQ.STATUS);

  // Chỉ trạng thái này mới hiện với người đọc. Khai báo một lần ở đây và được
  // repository dùng lại, nên không nơi nào viết tay chuỗi 'published' lần nữa.
  FAQ.PUBLIC_STATUS = FAQ.STATUS.PUBLISHED;

  FAQ.STATUS_LABELS = {
    draft: 'Draft',
    published: 'Published',
    hidden: 'Hidden',
    archived: 'Archived'
  };

  /**
   * Luồng trạng thái. Khai báo thành DỮ LIỆU thay vì if/else trong service -
   * cùng khuôn với Feedback / Contact ở Sprint 7.
   *
   * Từ 'archived' quay lại được 'draft' để admin dựng lại một mục cũ mà không
   * phải gõ lại từ đầu.
   */
  FAQ.STATUS_FLOW = {
    draft: ['published', 'hidden', 'archived'],
    published: ['hidden', 'archived', 'draft'],
    hidden: ['published', 'archived', 'draft'],
    archived: ['draft', 'published']
  };

  /**
   * Danh mục FAQ.
   *
   * `ruleType` gắn mỗi danh mục với một nhóm quy định, nên phần "Related Rules"
   * có mặc định đúng ngay khi admin chọn danh mục - không phải gán tay hai lần.
   * Admin vẫn ghi đè được trên từng mục.
   */
  FAQ.CATEGORIES = [
    { value: 'general', label: 'General', ruleType: 'website' },
    { value: 'accounts', label: 'Accounts', ruleType: 'website' },
    { value: 'membership', label: 'Membership', ruleType: 'website' },
    { value: 'recipes', label: 'Recipes', ruleType: 'recipe' },
    { value: 'contests', label: 'Contests', ruleType: 'contest' },
    { value: 'billing', label: 'Billing & Payments', ruleType: 'website' },
    { value: 'technical', label: 'Technical', ruleType: 'website' }
  ];

  FAQ.CATEGORY_VALUES = FAQ.CATEGORIES.map(c => c.value);

  FAQ.categoryLabel = (value) => {
    const found = FAQ.CATEGORIES.find(c => c.value === value);
    if (found) return found.label;
    return String(value || '')
      .split(/[_-]+/).filter(Boolean)
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ') || 'General';
  };

  /** Nhóm quy định mặc định của một danh mục - dùng khi admin không chỉ định. */
  FAQ.ruleTypeForCategory = (value) => {
    const found = FAQ.CATEGORIES.find(c => c.value === value);
    return found ? found.ruleType : null;
  };

  FAQ.init({
    /**
     * CHAR(100), KHÔNG PHẢI CHAR(36).
     *
     * Bảng này từng khai CHAR(36) trong khi users.id là CHAR(100) - một khoá
     * ngoại lệch kiểu (đã báo cáo ở Sprint 7). Migration
     * upgrade-faqs-to-help-center đã sửa cả cột lẫn ràng buộc.
     */
    id: {
      type: DataTypes.CHAR(100),
      primaryKey: true,
      allowNull: false
    },

    // Tiêu đề ngắn hiển thị trong accordion và kết quả tìm kiếm.
    title: { type: DataTypes.STRING(255), allowNull: false },
    // Câu hỏi đầy đủ, đúng cách người dùng thường hỏi.
    question: { type: DataTypes.TEXT, allowNull: false },
    // Câu trả lời. Cho phép NULL vì bản nháp sinh tự động chưa có nội dung thật.
    answer: { type: DataTypes.TEXT, allowNull: true },

    category: {
      type: DataTypes.STRING(100),
      allowNull: false,
      defaultValue: 'general'
    },

    status: {
      type: DataTypes.ENUM(...FAQ.STATUS_VALUES),
      allowNull: false,
      defaultValue: FAQ.STATUS.DRAFT
    },
    published_at: { type: DataTypes.DATE, allowNull: true },

    // --- Helpful (thay cho rating) ---
    helpful_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    not_helpful_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    view_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },

    /**
     * Nhóm quy định liên quan - CHỈ là một con trỏ.
     *
     * Phần "Related Rules" đọc thẳng bảng `rules` khi hiển thị, nên nội dung quy
     * định không bao giờ tồn tại hai bản.
     */
    related_rule_type: {
      type: DataTypes.ENUM('website', 'recipe', 'contest'),
      allowNull: true
    },

    // Câu hỏi trong Question Queue đã sinh ra mục này (nếu có).
    source_question_id: { type: DataTypes.CHAR(100), allowNull: true },

    author_id: { type: DataTypes.CHAR(100), allowNull: true },
    updated_by: { type: DataTypes.CHAR(100), allowNull: true },

    /**
     * Trục VÒNG ĐỜI (Epic 1, Sprint B Phần 3.1) - độc lập với `status`.
     *
     * `status` giữ trục XUẤT BẢN (draft / published / hidden); cột này giữ trục
     * TỒN TẠI. Giá trị 'archived' vẫn nằm trong ENUM status vì lịch sử, và
     * faqLifecycle.adapter có nhiệm vụ giữ hai bên luôn khớp nhau.
     */
    lifecycle_state: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'active'
    },
    purge_after: { type: DataTypes.DATE, allowNull: true }
  }, {
    sequelize,
    modelName: 'FAQ',
    tableName: 'faqs',
    timestamps: true,
    // Xoá mềm - cùng quy ước với rules / feedbacks / contacts.
    paranoid: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return FAQ;
};
