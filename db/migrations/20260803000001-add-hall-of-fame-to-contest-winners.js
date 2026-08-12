'use strict';

/**
 * HALL OF FAME (Sprint 5 Extension).
 *
 * KHÔNG tạo bảng mới. Hall of Fame là một TẦNG QUẢN LÝ đặt lên trên
 * `contest_winners` - nguồn sự thật DUY NHẤT về việc ai thắng giải nào vẫn là
 * bảng này, do luồng Contest Judging ghi vào. Nhân đôi dữ liệu người thắng
 * sang một bảng "hall_of_fame" riêng sẽ tạo ra hai bản ghi có thể lệch nhau.
 *
 * Vì vậy chỉ BỔ SUNG các cột phục vụ TRƯNG BÀY và KIỂM DUYỆT:
 *   - Ai thắng, hạng mấy, bài nào  -> cột cũ, CHỈ Contest Judging được ghi.
 *   - Hiện/ẩn, nổi bật, thứ tự,
 *     câu chuyện, ảnh trưng bày    -> cột mới, Hall of Fame được ghi.
 *
 * Toàn bộ cột mới đều có giá trị mặc định nên mọi giải đã trao từ trước tự
 * động trở thành "active + công khai", đúng hành vi hiện tại của trang
 * /contests/winners.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Vòng đời trưng bày. 'revoked' là XOÁ MỀM theo nghiệp vụ: cuộc thi vẫn
    // giữ nguyên lịch sử, chỉ Hall of Fame là ẩn đi (đề bài: "Do NOT hard
    // delete", "Contest keeps history").
    await queryInterface.addColumn('contest_winners', 'status', {
      type: Sequelize.ENUM('active', 'revoked'),
      allowNull: false,
      defaultValue: 'active',
      after: 'prize'
    });

    // Hiện trên trang công khai hay không (Hide / Publish).
    await queryInterface.addColumn('contest_winners', 'is_public', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      after: 'status'
    });

    // Nổi bật trên đầu Hall of Fame (Feature / Unfeature).
    await queryInterface.addColumn('contest_winners', 'is_featured', {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      after: 'is_public'
    });

    // Thứ tự trưng bày do admin sắp; nhỏ hơn lên trước.
    await queryInterface.addColumn('contest_winners', 'display_order', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0,
      after: 'is_featured'
    });

    // Mô tả giải thưởng - dài hơn cột `prize` (vốn chỉ là một dòng ngắn).
    await queryInterface.addColumn('contest_winners', 'award_description', {
      type: Sequelize.TEXT,
      allowNull: true,
      after: 'display_order'
    });

    // Câu chuyện / điểm nhấn về người thắng, hiển thị ở trang vinh danh.
    await queryInterface.addColumn('contest_winners', 'story', {
      type: Sequelize.TEXT,
      allowNull: true,
      after: 'award_description'
    });

    // Ảnh trưng bày riêng cho Hall of Fame; để trống thì dùng ảnh bài dự thi.
    await queryInterface.addColumn('contest_winners', 'display_image', {
      type: Sequelize.STRING(500),
      allowNull: true,
      after: 'story'
    });

    // Lý do thu hồi + dấu vết ai thu hồi, lúc nào. Ba cột này là nền cho Audit
    // Log Epic sau này mà KHÔNG cần dựng bảng nhật ký ở sprint hiện tại.
    await queryInterface.addColumn('contest_winners', 'revoke_reason', {
      type: Sequelize.TEXT,
      allowNull: true,
      after: 'display_image'
    });
    await queryInterface.addColumn('contest_winners', 'revoked_at', {
      type: Sequelize.DATE,
      allowNull: true,
      after: 'revoke_reason'
    });
    await queryInterface.addColumn('contest_winners', 'revoked_by', {
      type: Sequelize.CHAR(100), // khớp users.id (chuỗi có tiền tố, 40 ký tự)
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
      after: 'revoked_at'
    });

    // Trang công khai lọc theo (status, is_public) rồi sắp theo
    // (is_featured, display_order) - đánh đúng một chỉ mục cho đường đi đó.
    await queryInterface.addIndex('contest_winners', ['status', 'is_public'], {
      name: 'idx_contest_winners_visibility'
    });
    await queryInterface.addIndex('contest_winners', ['is_featured', 'display_order'], {
      name: 'idx_contest_winners_showcase'
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('contest_winners', 'idx_contest_winners_showcase').catch(() => {});
    await queryInterface.removeIndex('contest_winners', 'idx_contest_winners_visibility').catch(() => {});
    for (const col of [
      'revoked_by', 'revoked_at', 'revoke_reason', 'display_image', 'story',
      'award_description', 'display_order', 'is_featured', 'is_public', 'status'
    ]) {
      await queryInterface.removeColumn('contest_winners', col);
    }
  }
};
