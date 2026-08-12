'use strict';

/**
 * Sprint 8, Phần 2 - nâng bảng `faqs` thành FAQ Center.
 *
 * Bảng cũ được tạo ở Sprint 4 cho một tính năng hỏi-đáp nhỏ nằm trong Contest.
 * Phần 2 biến nó thành Help Center công khai của cả website, nên bảng phải mang
 * thêm: tiêu đề riêng, vòng đời xuất bản đầy đủ, số liệu Helpful/View, và liên
 * kết sang module Rules.
 *
 * MỞ RỘNG bảng đang có chứ KHÔNG dựng bảng thứ hai: đề bài nói rõ "Do NOT build
 * two independent FAQ systems". Bảy dòng dữ liệu hiện có được chuyển sang vòng
 * đời mới, không dòng nào bị bỏ lại.
 *
 * SỬA LUÔN LỖI KIỂU KHOÁ NGOẠI (đã báo cáo ở Sprint 7 nhưng để ngoài phạm vi
 * lúc đó): `faqs.id` và `faqs.author_id` đang là CHAR(36) trong khi `users.id`
 * là CHAR(100). Khoá ngoại lệch kiểu là một quả bom hẹn giờ, và Phần 2 thêm ba
 * bảng nữa trỏ tới faqs.id - không sửa bây giờ thì lỗi nhân lên gấp bốn.
 */

// Trạng thái cũ (pending/answered/hidden + cờ is_active) -> vòng đời mới.
//
// `is_active` bị BỎ HẲN: nó chồng nghĩa với status và hai nguồn sự thật cho cùng
// một câu hỏi "bài này có hiện không" là cách chắc chắn để chúng lệch nhau.
const OLD_STATUSES = ['pending', 'answered', 'hidden'];
const NEW_STATUSES = ['draft', 'published', 'hidden', 'archived'];

/**
 * Hợp của hai bộ trạng thái, ĐÃ LOẠI TRÙNG.
 *
 * 'hidden' có mặt ở CẢ hai bộ, và MySQL từ chối một ENUM chứa hai giá trị giống
 * nhau ("Column 'status' has duplicated value 'hidden' in ENUM"). Ghép thẳng hai
 * mảng là cái bẫy dễ vấp vì nhìn qua trông vô hại.
 */
const WIDENED_STATUSES = [...new Set([...OLD_STATUSES, ...NEW_STATUSES])];

module.exports = {
  async up(queryInterface, Sequelize) {
    const { sequelize } = queryInterface;

    // ----------------------------------------------------------------
    // 1. Sửa kiểu khoá - phải gỡ khoá ngoại trước khi đổi kiểu cột
    // ----------------------------------------------------------------
    await sequelize.query('ALTER TABLE faqs DROP FOREIGN KEY faqs_author_id_foreign_idx');

    await sequelize.query('ALTER TABLE faqs MODIFY id CHAR(100) NOT NULL');
    await sequelize.query('ALTER TABLE faqs MODIFY author_id CHAR(100) NULL');

    // Đặt lại khoá ngoại, nay đã khớp kiểu với users.id.
    await sequelize.query(
      'ALTER TABLE faqs ADD CONSTRAINT faqs_author_id_foreign_idx '
      + 'FOREIGN KEY (author_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL'
    );

    // ----------------------------------------------------------------
    // 2. Tiêu đề
    // ----------------------------------------------------------------
    // Đề bài tách Title khỏi Question (tìm kiếm chạy trên cả ba: title,
    // question, answer). Thêm dạng NULL, lấp dữ liệu, rồi mới siết NOT NULL.
    await queryInterface.addColumn('faqs', 'title', {
      type: Sequelize.STRING(255), allowNull: true
    });
    // Dòng cũ chưa có tiêu đề riêng: dùng chính câu hỏi, cắt cho vừa 255 ký tự.
    await sequelize.query('UPDATE faqs SET title = LEFT(question, 255) WHERE title IS NULL');
    await queryInterface.changeColumn('faqs', 'title', {
      type: Sequelize.STRING(255), allowNull: false
    });

    // ----------------------------------------------------------------
    // 3. Vòng đời xuất bản
    // ----------------------------------------------------------------
    // Nới ENUM trước khi chuyển dữ liệu: đổi thẳng sang bộ mới sẽ khiến MySQL
    // cắt các giá trị cũ thành chuỗi rỗng TRƯỚC khi kịp chạy UPDATE.
    await queryInterface.changeColumn('faqs', 'status', {
      type: Sequelize.ENUM(...WIDENED_STATUSES),
      allowNull: false,
      defaultValue: 'pending'
    });

    /**
     * Ánh xạ có tính tới CẢ is_active - đó là lý do không thể làm bằng một bảng
     * tra cứu đơn giản:
     *   answered + is_active = 1 -> published (đang hiện với người đọc)
     *   answered + is_active = 0 -> archived  (đã gỡ xuống, giữ lại nội dung)
     *   pending                  -> draft     (chưa có câu trả lời)
     *   hidden                   -> hidden    (giữ nguyên nghĩa)
     */
    await sequelize.query(
      "UPDATE faqs SET status = 'published' WHERE status = 'answered' AND is_active = 1"
    );
    await sequelize.query(
      "UPDATE faqs SET status = 'archived' WHERE status = 'answered' AND is_active = 0"
    );
    await sequelize.query("UPDATE faqs SET status = 'draft' WHERE status = 'pending'");

    await queryInterface.changeColumn('faqs', 'status', {
      type: Sequelize.ENUM(...NEW_STATUSES),
      allowNull: false,
      defaultValue: 'draft'
    });

    // is_active đã được chuyển hết vào status - bỏ đi để chỉ còn MỘT nguồn sự thật.
    await queryInterface.removeColumn('faqs', 'is_active');

    await queryInterface.addColumn('faqs', 'published_at', {
      type: Sequelize.DATE, allowNull: true
    });
    await sequelize.query(
      "UPDATE faqs SET published_at = created_at WHERE status = 'published'"
    );

    // ----------------------------------------------------------------
    // 4. Helpful (thay cho rating) + lượt xem
    // ----------------------------------------------------------------
    // Đếm sẵn trên dòng thay vì COUNT() bảng phiếu bầu mỗi lần hiển thị: trang
    // FAQ công khai đọc con số này ở MỌI mục, còn phiếu bầu thì chỉ ghi thêm.
    // Bảng faq_helpful_votes vẫn giữ chi tiết để chặn bầu trùng.
    await queryInterface.addColumn('faqs', 'helpful_count', {
      type: Sequelize.INTEGER, allowNull: false, defaultValue: 0
    });
    await queryInterface.addColumn('faqs', 'not_helpful_count', {
      type: Sequelize.INTEGER, allowNull: false, defaultValue: 0
    });
    await queryInterface.addColumn('faqs', 'view_count', {
      type: Sequelize.INTEGER, allowNull: false, defaultValue: 0
    });

    // ----------------------------------------------------------------
    // 5. Liên kết sang module Rules (Sprint 8, Phần 1)
    // ----------------------------------------------------------------
    /**
     * KHÔNG chép nội dung quy định vào FAQ - đề bài cấm rõ ("Do NOT duplicate
     * content"). Chỉ lưu NHÓM quy định mà mục FAQ này thuộc về; phần "Related
     * Rules" đọc thẳng từ bảng `rules` khi hiển thị.
     *
     * Cùng cột này phục vụ cả chiều ngược lại: trang /rules/:slug hiển thị
     * "Related FAQ" bằng cách lọc đúng giá trị của nó.
     */
    await queryInterface.addColumn('faqs', 'related_rule_type', {
      type: Sequelize.ENUM('website', 'recipe', 'contest'),
      allowNull: true
    });

    // Suy nhóm quy định từ danh mục sẵn có, để liên kết hai chiều hoạt động ngay
    // thay vì chờ admin gán tay từng mục.
    await sequelize.query("UPDATE faqs SET related_rule_type = 'recipe'  WHERE category = 'recipes'");
    await sequelize.query("UPDATE faqs SET related_rule_type = 'contest' WHERE category = 'contests'");
    await sequelize.query(
      "UPDATE faqs SET related_rule_type = 'website' WHERE category IN ('general', 'membership')"
    );

    // ----------------------------------------------------------------
    // 6. Nguồn gốc + người biên tập + xoá mềm
    // ----------------------------------------------------------------
    // Mục FAQ sinh tự động từ Question Queue giữ lại khoá về câu hỏi gốc, nên
    // admin luôn lần được vì sao nó tồn tại. Không đặt khoá ngoại: bảng
    // faq_questions được tạo ở migration SAU, và một FAQ vẫn phải sống được khi
    // câu hỏi gốc bị xoá.
    await queryInterface.addColumn('faqs', 'source_question_id', {
      type: Sequelize.CHAR(100), allowNull: true
    });

    await queryInterface.addColumn('faqs', 'updated_by', {
      type: Sequelize.CHAR(100),
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL'
    });

    await queryInterface.addColumn('faqs', 'deleted_at', {
      type: Sequelize.DATE, allowNull: true
    });

    // ----------------------------------------------------------------
    // 7. Chỉ mục - đúng bốn lối truy cập của module
    // ----------------------------------------------------------------
    // Trang công khai: bài đã xuất bản, mới cập nhật trước.
    await queryInterface.addIndex('faqs', ['status', 'updated_at'], {
      name: 'idx_faqs_status_updated'
    });
    // Bộ lọc danh mục.
    await queryInterface.addIndex('faqs', ['category', 'status'], {
      name: 'idx_faqs_category_status'
    });
    // "Related FAQ" trên trang Rules.
    await queryInterface.addIndex('faqs', ['related_rule_type', 'status'], {
      name: 'idx_faqs_rule_type_status'
    });
    // Popular Questions xếp theo lượt xem.
    await queryInterface.addIndex('faqs', ['status', 'view_count'], {
      name: 'idx_faqs_status_views'
    });
  },

  async down(queryInterface, Sequelize) {
    const { sequelize } = queryInterface;

    await queryInterface.removeIndex('faqs', 'idx_faqs_status_views').catch(() => {});
    await queryInterface.removeIndex('faqs', 'idx_faqs_rule_type_status').catch(() => {});
    await queryInterface.removeIndex('faqs', 'idx_faqs_category_status').catch(() => {});
    await queryInterface.removeIndex('faqs', 'idx_faqs_status_updated').catch(() => {});

    for (const column of [
      'deleted_at', 'updated_by', 'source_question_id', 'related_rule_type',
      'view_count', 'not_helpful_count', 'helpful_count', 'published_at', 'title'
    ]) {
      await queryInterface.removeColumn('faqs', column);
    }

    // Khôi phục is_active trước khi thu hẹp status - nó mang một nửa thông tin.
    await queryInterface.addColumn('faqs', 'is_active', {
      type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true
    });
    await sequelize.query("UPDATE faqs SET is_active = 0 WHERE status = 'archived'");

    await queryInterface.changeColumn('faqs', 'status', {
      type: Sequelize.ENUM(...WIDENED_STATUSES),
      allowNull: false,
      defaultValue: 'draft'
    });
    await sequelize.query("UPDATE faqs SET status = 'answered' WHERE status IN ('published', 'archived')");
    await sequelize.query("UPDATE faqs SET status = 'pending' WHERE status = 'draft'");
    await queryInterface.changeColumn('faqs', 'status', {
      type: Sequelize.ENUM('pending', 'answered', 'hidden'),
      allowNull: false,
      defaultValue: 'pending'
    });

    // Trả kiểu khoá về CHAR(36) như trước.
    await sequelize.query('ALTER TABLE faqs DROP FOREIGN KEY faqs_author_id_foreign_idx');
    await sequelize.query('ALTER TABLE faqs MODIFY id CHAR(36) NOT NULL');
    await sequelize.query('ALTER TABLE faqs MODIFY author_id CHAR(36) NULL');
    await sequelize.query(
      'ALTER TABLE faqs ADD CONSTRAINT faqs_author_id_foreign_idx '
      + 'FOREIGN KEY (author_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL'
    );
  }
};
