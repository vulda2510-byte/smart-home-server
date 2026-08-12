'use strict';

/**
 * Sprint 8, Phần 2 - ba bảng phụ của FAQ Center.
 *
 *   faq_questions      Question Queue: câu hỏi người dùng gửi lên, CHƯA xuất bản.
 *   faq_helpful_votes  Chi tiết phiếu Helpful, dùng để CHẶN BẦU TRÙNG.
 *   faq_settings       Ngưỡng gộp trùng và hành vi tạo FAQ nháp tự động.
 *
 * Cả ba thuộc CÙNG một module với `faqs` - luồng đề bài mô tả là một đường
 * thẳng: Question -> Duplicate Detection -> Counter -> Need Review -> Admin
 * Decision -> Published FAQ.
 *
 * Mọi khoá ngoại trỏ users.id / faqs.id đều là CHAR(100) - khớp kiểu thật sau
 * khi migration trước đã sửa faqs.id từ CHAR(36) lên CHAR(100).
 */

const QUESTION_STATUSES = [
  'pending',    // vừa gửi, chưa ai xem
  'reviewing',  // admin đang xử lý
  'converted',  // đã thành một mục FAQ
  'resolved',   // đã trả lời trực tiếp, không cần thành FAQ
  'archived'    // gác lại
];

module.exports = {
  async up(queryInterface, Sequelize) {
    // ================================================================
    // 1. QUESTION QUEUE
    // ================================================================
    await queryInterface.createTable('faq_questions', {
      id: {
        type: Sequelize.CHAR(100),
        primaryKey: true,
        allowNull: false
      },
      // Mã phiếu người dùng đọc được: QN-YYYYMMDD-NNNNNN.
      // Tiền tố 'QN' KHÔNG trùng với 'FB' (Feedback) hay 'CT' (Contact) - ba dãy
      // số hoàn toàn độc lập, đúng quy ước đã lập ở Sprint 7 Phần 4.
      ticket_number: {
        type: Sequelize.STRING(30),
        allowNull: false,
        unique: true
      },

      title: { type: Sequelize.STRING(255), allowNull: false },
      question: { type: Sequelize.TEXT, allowNull: false },
      category: {
        type: Sequelize.STRING(100),
        allowNull: false,
        defaultValue: 'general'
      },

      // NULL = khách gửi. ON DELETE SET NULL: xoá tài khoản không được làm mất
      // câu hỏi đã nhận, nó chỉ trở thành ẩn danh.
      user_id: {
        type: Sequelize.CHAR(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      // Thông tin liên hệ của KHÁCH. Thành viên để trống - danh tính lấy từ tài
      // khoản, cùng quy tắc với Feedback và Contact.
      guest_name: { type: Sequelize.STRING(150), allowNull: true },
      guest_email: { type: Sequelize.STRING(255), allowNull: true },

      status: {
        type: Sequelize.ENUM(...QUESTION_STATUSES),
        allowNull: false,
        defaultValue: 'pending'
      },

      /**
       * GỘP TRÙNG.
       *
       * `duplicate_of` trỏ tới câu hỏi ĐẠI DIỆN của nhóm. NULL nghĩa là chính nó
       * là đại diện.
       *
       * `times_asked` CHỈ có nghĩa trên dòng đại diện và luôn tính cả chính nó
       * (bắt đầu từ 1). Giữ số đếm sẵn thay vì COUNT() các dòng trùng mỗi lần
       * hiển thị: bảng Top Asked đọc con số này liên tục, còn nó chỉ tăng khi có
       * câu hỏi mới.
       *
       * Không đặt khoá ngoại tự trỏ: MySQL cho phép, nhưng nó sẽ chặn việc xoá
       * một đại diện mà toàn vẹn nhóm đã do service giữ (gỡ nhóm trước khi xoá).
       */
      duplicate_of: { type: Sequelize.CHAR(100), allowNull: true },
      times_asked: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 1
      },

      /**
       * Chữ ký chuẩn hoá dùng để phát hiện trùng.
       *
       * Sinh từ tiêu đề + câu hỏi sau khi hạ chữ thường, bỏ dấu câu và bỏ từ
       * dừng. So khớp bằng cột đã tính sẵn (có chỉ mục) thay vì LIKE trên TEXT ở
       * mọi lần gửi - nếu không, mỗi câu hỏi mới sẽ quét toàn bảng.
       */
      fingerprint: { type: Sequelize.STRING(191), allowNull: true },

      // Mục FAQ sinh ra từ câu hỏi này, nếu đã chuyển đổi.
      converted_faq_id: { type: Sequelize.CHAR(100), allowNull: true },

      // --- Chống spam: cùng bộ cột với feedbacks / contacts ---
      ip_address: { type: Sequelize.STRING(45), allowNull: true },
      user_agent: { type: Sequelize.STRING(500), allowNull: true },

      // Ghi chú nội bộ - KHÔNG BAO GIỜ gửi xuống người dùng.
      admin_note: { type: Sequelize.TEXT, allowNull: true },

      // Người gửi tự rút lại, cùng cửa sổ 24 giờ với Feedback / Contact.
      withdrawn_at: { type: Sequelize.DATE, allowNull: true },

      reviewed_by: {
        type: Sequelize.CHAR(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },

      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      },
      deleted_at: { type: Sequelize.DATE, allowNull: true }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    // Lối đọc chính của khu quản trị: hàng chờ theo trạng thái, mới nhất trước.
    await queryInterface.addIndex('faq_questions', ['status', 'created_at'], {
      name: 'idx_faq_questions_status_created'
    });
    // Phát hiện trùng - lối đọc NÓNG nhất, chạy ở mọi lần gửi câu hỏi.
    await queryInterface.addIndex('faq_questions', ['fingerprint'], {
      name: 'idx_faq_questions_fingerprint'
    });
    // Top Asked.
    await queryInterface.addIndex('faq_questions', ['times_asked'], {
      name: 'idx_faq_questions_times_asked'
    });
    // Trang "Profile > My Questions".
    await queryInterface.addIndex('faq_questions', ['user_id', 'created_at'], {
      name: 'idx_faq_questions_user_created'
    });
    // Các dòng trùng của một nhóm.
    await queryInterface.addIndex('faq_questions', ['duplicate_of'], {
      name: 'idx_faq_questions_duplicate_of'
    });
    // Chặn spam theo IP đọc đúng cặp cột này.
    await queryInterface.addIndex('faq_questions', ['ip_address', 'created_at'], {
      name: 'idx_faq_questions_ip_created'
    });

    // ================================================================
    // 2. PHIẾU HELPFUL
    // ================================================================
    /**
     * Bảng này TỒN TẠI CHỈ ĐỂ CHẶN BẦU TRÙNG. Con số hiển thị nằm ở
     * faqs.helpful_count / not_helpful_count.
     *
     * Danh tính người bầu: user_id nếu đã đăng nhập, ngược lại là IP. Khách
     * không có tài khoản nên IP là thứ duy nhất còn lại - không hoàn hảo (nhiều
     * người sau cùng một NAT sẽ chia nhau một lượt) nhưng đủ để chặn việc bấm
     * lại liên tục, mà không cần lưu thêm dữ liệu cá nhân nào.
     */
    await queryInterface.createTable('faq_helpful_votes', {
      id: {
        type: Sequelize.CHAR(100),
        primaryKey: true,
        allowNull: false
      },
      faq_id: {
        type: Sequelize.CHAR(100),
        allowNull: false,
        references: { model: 'faqs', key: 'id' },
        onUpdate: 'CASCADE',
        // Xoá một mục FAQ thì phiếu bầu của nó cũng hết ý nghĩa.
        onDelete: 'CASCADE'
      },
      user_id: {
        type: Sequelize.CHAR(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      // Khoá nhận dạng người bầu: 'usr-...' hoặc 'ip-...'. Gộp hai kiểu danh tính
      // vào MỘT cột để ràng buộc UNIQUE bên dưới bao được cả hai - nếu tách hai
      // cột thì UNIQUE sẽ không chặn được khách (NULL không đụng NULL trong MySQL).
      voter_key: { type: Sequelize.STRING(150), allowNull: false },
      helpful: { type: Sequelize.BOOLEAN, allowNull: false },

      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    // Một người bầu MỘT lần cho MỘT mục. Đổi ý thì cập nhật dòng đã có, không
    // chèn thêm - ràng buộc này là thứ bảo đảm điều đó ở tầng dữ liệu.
    await queryInterface.addConstraint('faq_helpful_votes', {
      fields: ['faq_id', 'voter_key'],
      type: 'unique',
      name: 'uq_faq_helpful_votes_faq_voter'
    });

    // ================================================================
    // 3. CẤU HÌNH
    // ================================================================
    /**
     * MỘT dòng duy nhất. Đề bài yêu cầu ngưỡng gộp trùng "admin may configure",
     * mặc định 10, và nói rõ hành vi tạo FAQ nháp "should be configurable later.
     * Keep the logic centralized".
     *
     * Bảng riêng của FAQ chứ không phải bảng cài đặt chung: "Website MAIN
     * Settings" là hạng mục RIÊNG chưa tới lượt, và dựng sẵn một bảng cài đặt
     * toàn cục ở đây sẽ lấn sang phạm vi đó.
     */
    await queryInterface.createTable('faq_settings', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        allowNull: false
      },
      // Số lần một câu hỏi được hỏi trước khi hệ thống tự tạo FAQ nháp.
      duplicate_threshold: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 10
      },
      // Tắt được để admin tự quyết định hoàn toàn.
      auto_draft_enabled: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      // Câu trả lời tạm của FAQ nháp sinh tự động - đúng câu chữ đề bài yêu cầu.
      auto_draft_answer: {
        type: Sequelize.TEXT,
        allowNull: false
      },
      updated_by: {
        type: Sequelize.CHAR(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP')
      }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    // id = 1 cố định: service luôn đọc đúng dòng này và tự tạo lại nếu thiếu,
    // nên không bao giờ có hai bộ cấu hình cùng tồn tại.
    await queryInterface.bulkInsert('faq_settings', [{
      id: 1,
      duplicate_threshold: 10,
      auto_draft_enabled: true,
      auto_draft_answer: 'This topic is currently under review by our support team.',
      updated_by: null,
      created_at: new Date(),
      updated_at: new Date()
    }]);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('faq_helpful_votes');
    await queryInterface.dropTable('faq_settings');
    await queryInterface.dropTable('faq_questions');
  }
};
