'use strict';
const { Model, DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  class Contest extends Model {
    static associate(models) {
      Contest.belongsTo(models.User, { as: 'author', foreignKey: 'author_id' });
      Contest.hasMany(models.ContestSubmission, { as: 'submissions', foreignKey: 'contest_id' });
      Contest.hasMany(models.ContestWinner, { as: 'winners', foreignKey: 'contest_id' });

      // Dùng lại đúng bảng categories của Recipes/Tips - không có danh mục riêng.
      Contest.belongsToMany(models.Category, {
        through: models.ContestCategory,
        foreignKey: 'contest_id',
        otherKey: 'category_id',
        as: 'categories'
      });
    }
  }

  // Giai đoạn của cuộc thi - phục vụ bộ lọc "Status" công khai.
  Contest.STATUS = {
    UPCOMING: 'upcoming',
    ONGOING: 'ongoing',
    CLOSED: 'closed'
  };

  // Trạng thái biên tập - phục vụ Draft / Publish. KHÁC hẳn STATUS ở trên:
  // chỉ 'published' mới lộ ra ngoài, 'draft' chỉ tác giả và admin nhìn thấy.
  // (Cùng quy ước với Recipe.STATUS / Tip.STATUS của hai module trước.)
  Contest.PUBLISH_STATUS = {
    DRAFT: 'draft',
    PUBLISHED: 'published'
  };

  Contest.TYPES = ['online', 'offline'];
  Contest.SCALES = ['small', 'medium', 'large'];

  Contest.init({
    id: {
      type: DataTypes.STRING(100),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4
    },
    title: {
      type: DataTypes.STRING(255),
      allowNull: false
    },
    slug: {
      type: DataTypes.STRING(255),
      allowNull: false
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    type: {
      type: DataTypes.STRING(50),
      defaultValue: 'online',
      allowNull: false
    },
    scale: {
      type: DataTypes.STRING(50),
      defaultValue: 'small',
      allowNull: false
    },
    status: {
      type: DataTypes.STRING(50),
      defaultValue: 'upcoming',
      allowNull: false
    },
    start_date: {
      type: DataTypes.DATE,
      allowNull: true
    },
    end_date: {
      type: DataTypes.DATE,
      allowNull: true
    },
    location: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    rules: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    prize_details: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    is_featured: {
      type: DataTypes.BOOLEAN,
      defaultValue: false
    },
    is_banned: {
      type: DataTypes.BOOLEAN,
      defaultValue: false
    },
    // Lượt xem trang chi tiết. Nguồn duy nhất cho thẻ "Views" ở trang
    // Contest Statistics (Sprint 3). Bộ đếm do repository tăng, không bao giờ
    // nhận giá trị từ client - sanitizeWritePayload không cho phép cột này.
    view_count: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0
    },
    // Ảnh đại diện. Cùng tên cột với recipes/tips để tầng upload và các view
    // dùng chung một quy ước.
    //
    // (Trước đây model khai báo `banner_image` - một cột CHƯA BAO GIỜ tồn tại
    // trong bảng contests, khiến MỌI truy vấn Contest.findAll() đổ lỗi
    // "Unknown column 'banner_image' in 'field list'" và toàn bộ trang danh
    // sách cuộc thi không chạy được. Đã bỏ hẳn.)
    thumbnail_url: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    // Nháp / đã xuất bản - xem chú thích ở PUBLISH_STATUS phía trên.
    /**
     * Trục VÒNG ĐỜI (Epic 1, Sprint B Phần 3.6) - ĐỘC LẬP với hai trục sẵn có.
     *
     *   status         upcoming / ongoing / closed  -> GIAI ĐOẠN cuộc thi
     *   publish_status draft / published            -> trục xuất bản
     *   lifecycle_state active / trash / purged     -> còn tồn tại không
     *
     * Một cuộc thi ĐANG DIỄN RA vẫn có thể nằm trong Thùng rác, và ngược lại
     * "đang diễn ra" KHÔNG BAO GIỜ có nghĩa là đã xoá. Đề bài nói rõ:
     * Contest Running != Lifecycle Trash.
     */
    lifecycle_state: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'active'
    },
    purge_after: { type: DataTypes.DATE, allowNull: true },

    publish_status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'draft'
    },
    ban_reason: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    author_id: {
      type: DataTypes.STRING(100),
      allowNull: true
    }
  }, {
    sequelize,
    modelName: 'Contest',
    tableName: 'contests',
    timestamps: true,
    // Soft delete: xoá cuộc thi không được làm mất bài dự thi / lịch sử trao giải.
    paranoid: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return Contest;
};