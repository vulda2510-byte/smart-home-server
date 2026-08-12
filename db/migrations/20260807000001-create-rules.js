'use strict';

/**
 * Sprint 8, Phần 1 - bảng `rules`.
 *
 * MỘT bảng cho CẢ BA nhóm quy định (Website / Recipe / Contest). Phân biệt bằng
 * cột `type` chứ không bằng ba bảng - đề bài nói rõ "Do NOT build three
 * independent CRUD modules", và ba bảng sẽ kéo theo ba repository, ba service,
 * ba trang quản trị cho cùng một hình dạng dữ liệu.
 *
 * THAY THẾ TRANG CŨ: /contests/rules trước đây là một trang EJS TĨNH, nội dung
 * viết cứng trong markup nên admin không sửa được gì nếu không đụng vào mã
 * nguồn. Năm mục của trang đó được CHUYỂN NGUYÊN VẸN thành dữ liệu ở cuối
 * migration này - "reuse anything valuable" theo đúng nghĩa đen.
 *
 * KHÔNG ĐỤNG tới cột `contests.rules`: đó là điều lệ RIÊNG của từng cuộc thi do
 * người tổ chức nhập, hoàn toàn khác với quy định chung của website. Hai thứ
 * cùng tên nhưng khác vai trò, gộp lại sẽ mất dữ liệu của mọi cuộc thi đã tạo.
 *
 * Mọi khoá ngoại trỏ users.id đều là CHAR(100) - khớp kiểu thật của cột đó
 * (id có tiền tố vai trò 'usr-...', không phải UUID trần).
 */

const TYPES = ['website', 'recipe', 'contest'];

/**
 * Nội dung lấy từ src/views/contests/contest-rules.ejs (trang tĩnh cũ).
 *
 * Giữ nguyên câu chữ tiếng Anh đã dùng với người đọc, chỉ tách thành từng mục
 * để hợp với cấu trúc accordion mới.
 */
const CONTEST_RULES = [
  {
    category: 'eligibility',
    title: 'Eligibility',
    content: 'Premium and VIP members may submit contest entries. '
      + 'Free members can browse contests and vote on submissions.'
  },
  {
    category: 'scoring',
    title: 'Scoring (Dual-Rating)',
    content: 'Like Rate: community likes on your submission.\n\n'
      + 'Star Rate: a combined score from engagement (likes and comments) and '
      + 'judge ratings on a 1 to 5 scale.'
  },
  {
    category: 'limits',
    title: 'Daily Limits',
    content: 'Questions and comments are limited per day by membership tier '
      + '(Free, Premium, and VIP) to prevent spam.'
  },
  {
    category: 'submission',
    title: 'Submissions',
    content: 'Submit one original recipe per contest unless the contest states otherwise.\n\n'
      + 'Include a photo and clear instructions.\n\n'
      + 'Plagiarized or offensive content will be removed.'
  },
  {
    category: 'winners',
    title: 'Winners',
    content: 'Winners are announced on the Winners page after each contest closes. '
      + 'Prizes vary by event.'
  }
];

/**
 * Bộ khởi tạo cho hai nhóm còn lại.
 *
 * Trang /rules/website và /rules/recipes phải có nội dung thật thì mục lục,
 * accordion và bộ lọc mới kiểm chứng được. Đây là bản NỀN để admin sửa lại qua
 * Rule Management, không phải văn bản pháp lý chốt hạ.
 */
const WEBSITE_RULES = [
  {
    category: 'general',
    title: 'Using This Website',
    content: 'These rules apply to everyone who visits James Thew, whether or not '
      + 'you have an account. By using the website you agree to follow them.'
  },
  {
    category: 'accounts',
    title: 'Accounts',
    content: 'One account per person. Keep your password private and let our support '
      + 'team know immediately if you believe someone else has accessed your account.\n\n'
      + 'You are responsible for everything posted from your account.'
  },
  {
    category: 'conduct',
    title: 'Community Conduct',
    content: 'Be civil. Harassment, hate speech, threats, and personal attacks are not '
      + 'permitted anywhere on the website, including comments and contest entries.'
  },
  {
    category: 'content',
    title: 'Content You Post',
    content: 'You keep ownership of what you post. You grant James Thew permission to '
      + 'display and promote it on the website.\n\n'
      + 'Do not post content you do not have the right to share.'
  },
  {
    category: 'privacy',
    title: 'Privacy',
    content: 'We collect only what we need to run the website. See the Support Center '
      + 'if you have a question about your data.'
  }
];

const RECIPE_RULES = [
  {
    category: 'submission',
    title: 'Submitting a Recipe',
    content: 'Every recipe needs a title, an ingredient list, and clear step-by-step '
      + 'instructions. Recipes missing any of these may be returned for revision.'
  },
  {
    category: 'content_quality',
    title: 'Quality Standards',
    content: 'Write measurements and cooking times precisely enough that another cook '
      + 'can follow along and get the same result.'
  },
  {
    category: 'images',
    title: 'Photographs',
    content: 'Use your own photographs of the finished dish. Stock photography and '
      + 'images taken from other websites are not accepted.'
  },
  {
    category: 'copyright',
    title: 'Originality and Credit',
    content: 'Publish only recipes you developed or have permission to publish. '
      + 'If a recipe is adapted from another source, credit that source in the description.'
  },
  {
    category: 'moderation',
    title: 'Review and Moderation',
    content: 'Administrators may edit, unpublish, or remove a recipe that breaks these '
      + 'rules. You will be notified when that happens.'
  }
];

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('rules', {
      id: {
        type: Sequelize.CHAR(100),
        primaryKey: true,
        allowNull: false
      },

      // Nhóm quy định. ENUM chứ không phải chuỗi tự do: cả ba trang công khai và
      // bộ lọc quản trị đều dựa vào đúng ba giá trị này.
      type: {
        type: Sequelize.ENUM(...TYPES),
        allowNull: false
      },

      // Danh mục trong một nhóm. VARCHAR chứ không ENUM: mỗi nhóm có bộ danh mục
      // riêng và chúng còn thay đổi, mà đổi ENUM thì phải chạy migration.
      category: {
        type: Sequelize.STRING(100),
        allowNull: false,
        defaultValue: 'general'
      },

      title: { type: Sequelize.STRING(255), allowNull: false },
      content: { type: Sequelize.TEXT, allowNull: false },

      // Thứ tự hiển thị TRONG một nhóm. Không phải khoá duy nhất: hai mục trùng
      // số vẫn hiển thị được (rơi về sắp theo tiêu đề), nên thao tác kéo thả sắp
      // xếp không bao giờ thất bại giữa chừng vì đụng ràng buộc.
      display_order: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
      },

      // Mặc định FALSE: một mục vừa tạo không được tự xuất hiện trước công chúng
      // khi admin còn đang soạn dở.
      published: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },

      // ON DELETE SET NULL: xoá một tài khoản admin không được kéo theo quy định
      // mà họ từng soạn.
      created_by: {
        type: Sequelize.CHAR(100),
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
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
      },
      // Xoá mềm, cùng quy ước với feedbacks / contacts / users. KHÔNG phải tính
      // năng Trash của Epic: không có giao diện khôi phục nào được dựng ở Phần 1,
      // đây chỉ là lưới an toàn cho thao tác xoá của admin.
      deleted_at: { type: Sequelize.DATE, allowNull: true }
    }, {
      charset: 'utf8mb4',
      collate: 'utf8mb4_unicode_ci',
      engine: 'InnoDB'
    });

    // Lối đọc chính của trang công khai: một nhóm, đã xuất bản, theo thứ tự.
    await queryInterface.addIndex('rules', ['type', 'published', 'display_order'], {
      name: 'idx_rules_type_published_order'
    });
    // Bộ lọc danh mục ở cả trang công khai lẫn khu quản trị.
    await queryInterface.addIndex('rules', ['type', 'category'], {
      name: 'idx_rules_type_category'
    });

    // ----------------------------------------------------------------
    // Dữ liệu khởi tạo
    // ----------------------------------------------------------------
    // Tác giả là tài khoản admin mặc định nếu có; nếu chưa có thì để NULL -
    // migration không được hỏng chỉ vì thứ tự chạy seeder khác nhau.
    const [admins] = await queryInterface.sequelize.query(
      "SELECT id FROM users WHERE email = 'admin@jamesthew.com' LIMIT 1"
    );
    const authorId = admins.length ? admins[0].id : null;

    const now = new Date();
    const rows = [];
    const push = (type, list) => {
      list.forEach((rule, index) => {
        rows.push({
          // UUID() do MySQL sinh không dùng được ở bulkInsert, nên id ghép ở đây.
          id: `rul-${type}-${String(index + 1).padStart(3, '0')}-${Date.now().toString(36)}`,
          type,
          category: rule.category,
          title: rule.title,
          content: rule.content,
          // Cách nhau 10 để chèn một mục vào giữa không phải đánh số lại cả nhóm.
          display_order: (index + 1) * 10,
          // Bộ khởi tạo xuất bản ngay: trang /contests/rules cũ vốn đã công khai,
          // nên thay thế nó bằng ba trang rỗng sẽ là một bước lùi thấy rõ.
          published: true,
          created_by: authorId,
          updated_by: authorId,
          created_at: now,
          updated_at: now,
          deleted_at: null
        });
      });
    };

    push('website', WEBSITE_RULES);
    push('recipe', RECIPE_RULES);
    push('contest', CONTEST_RULES);

    await queryInterface.bulkInsert('rules', rows);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('rules');
  }
};
