'use strict';
const { Model } = require('sequelize');

/**
 * RULE (Sprint 8, Phần 1) - một mục quy định của website.
 *
 * MỘT model cho CẢ BA nhóm (Website / Recipe / Contest), phân biệt bằng `type`.
 * Ba nhóm có cùng hình dạng dữ liệu và cùng vòng đời (soạn -> xuất bản -> gỡ),
 * nên tách thành ba model sẽ nhân ba mọi thứ phía sau nó.
 *
 * Contest Rules KHÔNG còn là tính năng độc lập: nó chỉ là `type = 'contest'` ở
 * đây. Trang tĩnh /contests/rules cũ đã bị thay bằng /rules/contests.
 *
 * ĐỪNG NHẦM với cột `contests.rules`: đó là điều lệ RIÊNG của từng cuộc thi do
 * người tổ chức nhập khi tạo cuộc thi. Model này là quy định CHUNG của cả
 * website và do admin quản lý.
 */
module.exports = (sequelize, DataTypes) => {
  class Rule extends Model {
    static associate(models) {
      Rule.belongsTo(models.User, { as: 'author', foreignKey: 'created_by' });
      Rule.belongsTo(models.User, { as: 'editor', foreignKey: 'updated_by' });
    }
  }

  Rule.TYPES = {
    WEBSITE: 'website',
    RECIPE: 'recipe',
    CONTEST: 'contest'
  };

  Rule.TYPE_VALUES = Object.values(Rule.TYPES);

  /**
   * Mô tả từng nhóm - MỘT nguồn duy nhất cho: trang tổng /rules, tiêu đề của ba
   * trang con, bộ lọc quản trị và thẻ điều hướng.
   *
   * `slug` là đoạn xuất hiện trên URL. Cố ý KHÁC `value` ở hai nhóm:
   * /rules/recipes và /rules/contests đọc tự nhiên hơn /rules/recipe, và đề bài
   * cũng ghi đúng dạng số nhiều. Việc đổi qua lại nằm gọn ở model nên không nơi
   * nào khác phải biết đến sự khác biệt này.
   */
  Rule.TYPE_META = [
    {
      value: Rule.TYPES.WEBSITE,
      slug: 'website',
      label: 'Website Rules',
      shortLabel: 'Website',
      description: 'How to use James Thew, what we expect from every visitor, '
        + 'and what happens to the content you post.'
    },
    {
      value: Rule.TYPES.RECIPE,
      slug: 'recipes',
      label: 'Recipe Rules',
      shortLabel: 'Recipe',
      description: 'What every published recipe must include, and the quality and '
        + 'originality standards we hold them to.'
    },
    {
      value: Rule.TYPES.CONTEST,
      slug: 'contests',
      label: 'Contest Rules',
      shortLabel: 'Contest',
      description: 'Who may enter a contest, how entries are scored, and how '
        + 'winners are chosen and announced.'
    }
  ];

  /**
   * Danh mục gợi ý cho TỪNG nhóm.
   *
   * Cột `category` là VARCHAR nên admin nhập được giá trị ngoài danh sách này;
   * đây là bộ chuẩn để ô chọn và bộ lọc có sẵn lựa chọn, không phải một ràng
   * buộc. Trang công khai vẫn dựng bộ lọc từ DỮ LIỆU THẬT (những danh mục đang
   * thực sự có bài), nên một danh mục tự nhập vẫn lọc được bình thường.
   */
  Rule.CATEGORIES = {
    website: [
      { value: 'general', label: 'General' },
      { value: 'accounts', label: 'Accounts' },
      { value: 'conduct', label: 'Community Conduct' },
      { value: 'content', label: 'Content' },
      { value: 'privacy', label: 'Privacy' }
    ],
    recipe: [
      { value: 'submission', label: 'Submission' },
      { value: 'content_quality', label: 'Quality Standards' },
      { value: 'images', label: 'Photographs' },
      { value: 'copyright', label: 'Originality & Credit' },
      { value: 'moderation', label: 'Review & Moderation' }
    ],
    contest: [
      { value: 'eligibility', label: 'Eligibility' },
      { value: 'submission', label: 'Submission' },
      { value: 'scoring', label: 'Scoring' },
      { value: 'limits', label: 'Daily Limits' },
      { value: 'winners', label: 'Winners' },
      { value: 'conduct', label: 'Conduct' }
    ]
  };

  /** Nhãn đẹp cho một danh mục; giá trị lạ thì tự chuyển thành Title Case. */
  Rule.categoryLabel = (type, value) => {
    const list = Rule.CATEGORIES[type] || [];
    const found = list.find(c => c.value === value);
    if (found) return found.label;
    return String(value || '')
      .split(/[_-]+/)
      .filter(Boolean)
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ') || 'General';
  };

  /** Đổi đoạn URL ('recipes') sang giá trị lưu trong bảng ('recipe'). */
  Rule.typeFromSlug = (slug) => {
    const meta = Rule.TYPE_META.find(t => t.slug === String(slug || '').toLowerCase());
    return meta ? meta.value : null;
  };

  Rule.metaFor = (type) => Rule.TYPE_META.find(t => t.value === type) || null;

  Rule.init({
    // CHAR(100) như mọi id khác trong dự án (id có tiền tố loại).
    id: {
      type: DataTypes.CHAR(100),
      primaryKey: true,
      allowNull: false
    },

    type: {
      type: DataTypes.ENUM(...Rule.TYPE_VALUES),
      allowNull: false
    },
    category: {
      type: DataTypes.STRING(100),
      allowNull: false,
      defaultValue: 'general'
    },

    title: { type: DataTypes.STRING(255), allowNull: false },
    content: { type: DataTypes.TEXT, allowNull: false },

    // Thứ tự trong nhóm. Bước nhảy 10 khi khởi tạo để chèn vào giữa không phải
    // đánh số lại cả nhóm.
    display_order: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },

    // Mặc định FALSE: mục mới không tự lên trang công khai khi còn soạn dở.
    published: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },

    created_by: { type: DataTypes.CHAR(100), allowNull: true },
    updated_by: { type: DataTypes.CHAR(100), allowNull: true },

    /**
     * Trục VÒNG ĐỜI (Epic 1, Sprint B Phần 3.1) - độc lập với `published`.
     *
     * `published` trả lời "có hiện ra ngoài không"; cột này trả lời "còn tồn tại
     * không". Một quy định đã xuất bản vẫn có thể đang nằm trong Thùng rác.
     * Từ vựng hợp lệ do LifecycleEvent.LIFECYCLE_STATES giữ - không viết tay
     * chuỗi trạng thái ở nơi nào khác.
     */
    lifecycle_state: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'active'
    },
    // Mốc được phép xoá vĩnh viễn. Chỉ có nghĩa khi đang ở 'trash'.
    purge_after: { type: DataTypes.DATE, allowNull: true }
  }, {
    sequelize,
    modelName: 'Rule',
    tableName: 'rules',
    timestamps: true,
    // Xoá mềm - admin xoá nhầm một quy định không được làm mất hẳn nội dung.
    paranoid: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return Rule;
};
