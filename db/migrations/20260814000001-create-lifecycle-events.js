'use strict';

/**
 * Epic 1 - Sprint B Phần 2: bảng `lifecycle_events`.
 *
 * ĐÂY LÀ BẢNG DÙNG CHUNG DUY NHẤT của Lifecycle Platform. Sprint A đã chốt:
 * KHÔNG có `lifecycle_records`. Trạng thái vòng đời nằm trong CHÍNH bảng của
 * từng thực thể (recipes.lifecycle_state, tips.lifecycle_state, ...), còn bảng
 * này chỉ giữ LỊCH SỬ các lần chuyển trạng thái.
 *
 * BA VAI TRÒ, MỘT BẢNG:
 *   Timeline        -> mọi dòng của một thực thể, xếp theo `seq`
 *   Chỉ mục hiện tại -> các dòng is_current = 1 (một dòng cho mỗi thực thể)
 *   Nhật ký kiểm toán -> mọi dòng, kể cả thất bại và từ chối quyền
 *
 * VÌ SAO CẦN `is_current`:
 * Bỏ `lifecycle_records` đồng nghĩa trạng thái nằm rải ở 15 bảng. Trash Center
 * và Lifecycle Admin Center lại cần MỘT danh sách có lọc, sắp xếp và phân trang
 * trên TẤT CẢ module - nếu đọc thẳng 15 bảng thì mỗi lần mở trang là một câu
 * UNION 15 nhánh. `is_current` biến bảng này thành chỉ mục chéo: đúng một dòng
 * "hiện hành" cho mỗi thực thể, nên Trash chỉ còn là một truy vấn có chỉ mục.
 *
 * VÌ SAO KHÔNG CÓ MỘT KHOÁ NGOẠI NÀO:
 *   - entity_id trỏ tới 15 bảng khác nhau tuỳ entity_type -> MySQL không có
 *     khoá ngoại đa hình.
 *   - Quan trọng hơn: Sprint A Quyết định 11 chốt "purged = xoá thật khỏi cơ sở
 *     dữ liệu". Nếu có khoá ngoại, dòng lịch sử sẽ bị xoá theo đúng lúc nó trở
 *     thành BẰNG CHỨNG DUY NHẤT rằng thực thể từng tồn tại.
 *   - actor_id cũng KHÔNG đặt khoá ngoại (khác support_events): ON DELETE SET
 *     NULL sẽ xoá trắng tên người thao tác khi tài khoản họ bị purge. Liên kết
 *     tới User vẫn khai báo ở tầng model để join khi cần.
 *
 * BẤT BIẾN: CHỈ GHI THÊM. Repository không có update() và không có destroy().
 * Ngoại lệ DUY NHẤT là hạ cờ is_current của dòng cũ - xem lifecycleEngine.
 */

// Tên sự kiện ĐÃ ĐÓNG BĂNG ở Sprint B Phần 2 Bước 8. Cột dùng VARCHAR chứ không
// ENUM: thêm một sự kiện mới không được phép kéo theo ALTER TABLE trên một bảng
// nhật ký sẽ rất lớn. Danh sách hợp lệ do model canh giữ.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('lifecycle_events', {
      // CHAR(100) như mọi id khác trong dự án (id có tiền tố loại).
      id: {
        type: Sequelize.CHAR(100),
        primaryKey: true,
        allowNull: false
      },

      // --- Sự kiện ---
      event_type: { type: Sequelize.STRING(50), allowNull: false },

      /**
       * Nhóm sự kiện. Tách riêng vì `is_current` CHỈ áp dụng cho 'transition':
       * một lần xoá bị từ chối không làm thực thể đổi trạng thái, nên nó không
       * bao giờ được phép nhận cờ hiện hành - nếu không, đúng một lần từ chối sẽ
       * làm thực thể biến mất khỏi Trash Center.
       */
      event_category: { type: Sequelize.STRING(20), allowNull: false },

      /**
       * Phiên bản hợp đồng sự kiện (Sprint A Quyết định 6).
       * Epic 2-6 đọc bảng này; thêm trường thì giữ nguyên version, đổi kiểu hay
       * bỏ trường thì tăng version và phát song song hai bản trong giai đoạn
       * chuyển tiếp.
       */
      event_version: { type: Sequelize.SMALLINT, allowNull: false, defaultValue: 1 },

      // --- Thực thể ---
      // VARCHAR chứ KHÔNG ENUM: support_events từng dùng ENUM cho ticket_type và
      // Sprint 8 đã phải ALTER TABLE chỉ để thêm 'faq_question'. Với 15 module
      // thì đó là 15 lần ALTER - lấy đúng bài học đó ra dùng.
      entity_type: { type: Sequelize.STRING(50), allowNull: false },
      entity_id: { type: Sequelize.CHAR(100), allowNull: false },

      // --- Hai trục trạng thái, độc lập nhau (Sprint A Quyết định 2) ---
      publication_state_before: { type: Sequelize.STRING(30), allowNull: true },
      publication_state_after: { type: Sequelize.STRING(30), allowNull: true },
      lifecycle_state_before: { type: Sequelize.STRING(30), allowNull: true },
      lifecycle_state_after: { type: Sequelize.STRING(30), allowNull: true },

      // --- Ai làm ---
      // NULL = hệ thống / tự động hoá / khách (khách không có tài khoản).
      actor_id: { type: Sequelize.CHAR(100), allowNull: true },
      actor_role: { type: Sequelize.STRING(30), allowNull: true },
      // Lối vào đã sinh ra sự kiện: user | admin | system | automation | migration.
      source: { type: Sequelize.STRING(30), allowNull: false, defaultValue: 'system' },

      // Lý do người dùng nhập, hoặc lý do adapter từ chối.
      reason: { type: Sequelize.TEXT, allowNull: true },

      /**
       * Điểm mở rộng DUY NHẤT cho dữ liệu riêng của từng module (Sprint A khuyến
       * nghị 5). Mọi chi tiết đặc thù đi vào đây - không bao giờ thêm cột mới,
       * nếu không bảng này sẽ phình đúng thành `lifecycle_records` mà Quyết định
       * 1 đã bỏ.
       */
      metadata: { type: Sequelize.JSON, allowNull: true },

      // --- Gom nhóm ---
      // Một thao tác hàng loạt (Sprint A Quyết định 8) -> một batch_id chung.
      batch_id: { type: Sequelize.CHAR(100), allowNull: true },
      // Một chuỗi nghiệp vụ xuyên nhiều thực thể / nhiều bước.
      correlation_id: { type: Sequelize.CHAR(100), allowNull: true },

      /**
       * Đúng MỘT dòng hiện hành cho mỗi thực thể. Ràng buộc thật do khoá duy
       * nhất trên cột sinh `current_entity_key` bên dưới giữ, không phải do quy
       * ước trong mã.
       */
      is_current: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },

      // Tạo ở độ chính xác mặc định rồi nâng lên DATETIME(3) ngay bên dưới:
      // queryInterface.createTable không nhận kiểu thô kèm giá trị mặc định
      // literal. Cùng cách 20260806000002 đã nâng support_events.
      created_at: {
        type: Sequelize.DATE,
        allowNull: false
      }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    /**
     * `seq` - thứ tự GHI do cơ sở dữ liệu cấp, khoá sắp xếp chính của Timeline.
     *
     * created_at KHÔNG đủ, kể cả ở DATETIME(3): nhiều sự kiện của cùng một thao
     * tác vẫn rơi vào cùng một mốc và khi đó thứ tự trả về là bất kỳ. Sprint 7
     * Phần 4 đã gặp đúng lỗi này (Reply History đảo ngược hai câu trả lời) và
     * phải sửa bằng chính cách dưới đây.
     *
     * Thêm bằng ALTER: cột AUTO_INCREMENT bắt buộc phải là khoá, mà khoá chính
     * đã là `id`, nên phải kèm UNIQUE ngay trong cùng một câu lệnh.
     */
    await queryInterface.sequelize.query(`
      ALTER TABLE lifecycle_events
        MODIFY created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        ADD COLUMN seq BIGINT NOT NULL AUTO_INCREMENT,
        ADD UNIQUE KEY uq_lifecycle_events_seq (seq)
    `);

    /**
     * Bất biến "đúng một dòng hiện hành cho mỗi thực thể".
     *
     * MySQL KHÔNG có chỉ mục có điều kiện (partial index), nên không thể viết
     * thẳng UNIQUE ... WHERE is_current = 1 như Sprint A phác. Cách tương đương:
     * một cột SINH RA, mang giá trị 'entity_type:entity_id' khi is_current = 1
     * và NULL khi không - MySQL cho phép trùng NULL trong khoá duy nhất, nên
     * ràng buộc chỉ siết đúng các dòng hiện hành.
     *
     * Đặt ràng buộc ở CƠ SỞ DỮ LIỆU chứ không ở tầng dịch vụ là điều duy nhất
     * khiến rủi ro "is_current lệch" (Sprint A R9) chịu đựng được: hai dòng cùng
     * hiện hành sẽ bị từ chối ngay, thay vì âm thầm làm một mục biến mất khỏi
     * Trash Center.
     */
    await queryInterface.sequelize.query(`
      ALTER TABLE lifecycle_events
        ADD COLUMN current_entity_key VARCHAR(160)
          GENERATED ALWAYS AS (
            IF(is_current = 1, CONCAT(entity_type, ':', entity_id), NULL)
          ) STORED,
        ADD UNIQUE KEY uq_lifecycle_events_current (current_entity_key)
    `);

    // Timeline của MỘT thực thể - lối đọc chính.
    await queryInterface.addIndex('lifecycle_events', ['entity_type', 'entity_id', 'seq'], {
      name: 'idx_lifecycle_events_entity'
    });
    // Trash Center / Admin Center: "mọi thực thể đang ở trạng thái X", mọi module.
    await queryInterface.addIndex('lifecycle_events', ['is_current', 'lifecycle_state_after', 'seq'], {
      name: 'idx_lifecycle_events_current_state'
    });
    // Tra cứu một thao tác hàng loạt (để hoàn tác cả lô).
    await queryInterface.addIndex('lifecycle_events', ['batch_id', 'seq'], {
      name: 'idx_lifecycle_events_batch'
    });
    // Tra cứu một chuỗi nghiệp vụ.
    await queryInterface.addIndex('lifecycle_events', ['correlation_id', 'seq'], {
      name: 'idx_lifecycle_events_correlation'
    });
    // Dòng thời gian toàn hệ thống + thống kê theo loại sự kiện.
    await queryInterface.addIndex('lifecycle_events', ['event_type', 'created_at'], {
      name: 'idx_lifecycle_events_type_time'
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('lifecycle_events');
  }
};
