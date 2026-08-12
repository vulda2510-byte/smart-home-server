'use strict';
const { Model } = require('sequelize');

/**
 * FAQ HELPFUL VOTE (Sprint 8, Phần 2).
 *
 * Bảng này TỒN TẠI CHỈ ĐỂ CHẶN BẦU TRÙNG. Con số hiển thị nằm ở
 * faqs.helpful_count / faqs.not_helpful_count - trang công khai đọc chúng ở mọi
 * mục, nên COUNT() bảng này mỗi lần hiển thị sẽ là một phép đếm thừa trên đường
 * đi nóng nhất của module.
 *
 * DANH TÍNH NGƯỜI BẦU gộp vào MỘT cột `voter_key`:
 *   'usr-<id>' khi đã đăng nhập
 *   'ip-<địa chỉ>' khi là khách
 * Gộp vì ràng buộc UNIQUE(faq_id, voter_key) phải chặn được CẢ HAI loại. Nếu
 * tách thành hai cột user_id/ip_address thì UNIQUE sẽ vô hiệu với khách - trong
 * MySQL, NULL không bao giờ đụng NULL, nên mọi khách đều lọt qua.
 *
 * Đây là biện pháp chặn bấm lại, KHÔNG phải chống gian lận: nhiều người sau cùng
 * một NAT sẽ chia nhau một lượt bầu. Đổi lại, không phải lưu thêm bất cứ dữ liệu
 * cá nhân nào của khách.
 */
module.exports = (sequelize, DataTypes) => {
  class FaqHelpfulVote extends Model {
    static associate(models) {
      FaqHelpfulVote.belongsTo(models.FAQ, { as: 'faq', foreignKey: 'faq_id' });
      FaqHelpfulVote.belongsTo(models.User, { as: 'voter', foreignKey: 'user_id' });
    }

    /** Khoá nhận dạng người bầu - một chỗ duy nhất dựng nó. */
    static voterKeyFor({ userId = null, ipAddress = null }) {
      if (userId) return `usr-${userId}`;
      if (ipAddress) return `ip-${ipAddress}`;
      return null;
    }
  }

  FaqHelpfulVote.init({
    id: {
      type: DataTypes.CHAR(100),
      primaryKey: true,
      allowNull: false
    },
    faq_id: { type: DataTypes.CHAR(100), allowNull: false },
    user_id: { type: DataTypes.CHAR(100), allowNull: true },
    voter_key: { type: DataTypes.STRING(150), allowNull: false },
    // true = Helpful, false = Not helpful. Chỉ hai giá trị - đề bài đã bỏ rating.
    helpful: { type: DataTypes.BOOLEAN, allowNull: false }
  }, {
    sequelize,
    modelName: 'FaqHelpfulVote',
    tableName: 'faq_helpful_votes',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });

  return FaqHelpfulVote;
};
