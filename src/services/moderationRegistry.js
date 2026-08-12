'use strict';
const recipeRepository = require('../repositories/recipe.repository');
const tipRepository = require('../repositories/tip.repository');
const ruleRepository = require('../repositories/rule.repository');
const faqRepository = require('../repositories/faq.repository');
const faqQuestionRepository = require('../repositories/faqQuestion.repository');
const feedbackRepository = require('../repositories/feedback.repository');
const contactRepository = require('../repositories/contact.repository');
const announcementRepository = require('../repositories/announcement.repository');
const contestRepository = require('../repositories/contest.repository');
const contestSubmissionRepository = require('../repositories/contestSubmission.repository');
const membershipPlanRepository = require('../repositories/membershipPlan.repository');

/**
 * SỔ ĐĂNG KÝ MODULE của Moderation Center (Epic 1, Sprint C Phần 2).
 *
 * Moderation Center đọc lifecycle_events - ở đó mỗi dòng chỉ có `entity_type` và
 * `entity_id`, không có tiêu đề, không có chủ sở hữu (cố ý: Sprint A Quyết định
 * 1 giữ bảng sự kiện hẹp để nó không phình thành bảng lifecycle_records đã bị
 * bỏ). Muốn hiển thị được thì phải tra ngược về module - và ĐÂY là nơi duy nhất
 * biết "entity_type nào thì hỏi repository nào".
 *
 * VÌ SAO LÀ BẢNG DỮ LIỆU CHỨ KHÔNG PHẢI if/switch:
 * moderation.service tuyệt đối KHÔNG được chứa `if (entityType === 'recipe')`.
 * Có 11 module hôm nay và Epic sau sẽ thêm; mỗi câu if là một chỗ phải sửa lại
 * khi thêm module thứ 12. Ở đây thêm module = thêm MỘT phần tử vào MODULES, và
 * không có nhánh nào lọt qua mà không xuất hiện trong bảng này.
 *
 * SỔ ĐĂNG KÝ KHÔNG CHỨA QUY TẮC NGHIỆP VỤ. Nó không quyết định khi nào được xoá,
 * ai được duyệt, cuộc thi đang chạy có được purge không - toàn bộ những điều đó
 * nằm trong adapter của từng module và không được sao chép sang đây.
 *
 * `hydrate` chỉ làm một việc: đổi tên cột thành khuôn hiển thị chung. Nó không
 * đọc thêm bảng nào, không tính toán gì, không gọi service nào.
 */

// Các chuỗi entity_type dưới đây phải TRÙNG KHỚP tham số super(...) của adapter
// tương ứng trong Sprint B. Lệch một ký tự thì hàng đợi sẽ rỗng mà không báo lỗi.
const MODULES = [
  {
    entityType: 'recipe',
    label: 'Recipe',
    plural: 'Recipes',
    repository: recipeRepository,
    apiBase: '/api/v1/recipes',
    hydrate: row => ({
      title: row.title || null,
      subtitle: row.slug || null,
      ownerId: row.user_id || null,
      status: row.status || null
    })
  },
  {
    entityType: 'tip',
    label: 'Tip',
    plural: 'Tips',
    repository: tipRepository,
    apiBase: '/api/v1/tips',
    hydrate: row => ({
      title: row.title || null,
      subtitle: row.slug || null,
      ownerId: row.user_id || null,
      status: row.status || null
    })
  },
  {
    entityType: 'rule',
    label: 'Rule',
    plural: 'Rules',
    repository: ruleRepository,
    apiBase: '/api/v1/rules',
    hydrate: row => ({
      title: row.title || null,
      subtitle: row.category || null,
      ownerId: row.created_by || null,
      // Rules dùng cờ boolean `published` chứ không có cột status - quy đổi tại
      // đây để mọi module trả về cùng một khuôn, KHÔNG đổi cấu trúc của Rules.
      status: row.published ? 'published' : 'draft'
    })
  },
  {
    entityType: 'faq',
    label: 'FAQ',
    plural: 'FAQs',
    repository: faqRepository,
    apiBase: '/api/v1/faq',
    hydrate: row => ({
      title: row.title || null,
      subtitle: row.category || null,
      ownerId: row.author_id || null,
      status: row.status || null
    })
  },
  {
    entityType: 'faq_question',
    label: 'FAQ Question',
    plural: 'FAQ Questions',
    repository: faqQuestionRepository,
    apiBase: '/api/v1/faq/questions',
    hydrate: row => ({
      title: row.title || null,
      subtitle: null,
      ownerId: row.user_id || null,
      status: row.status || null
    })
  },
  {
    entityType: 'feedback',
    label: 'Feedback',
    plural: 'Feedback',
    repository: feedbackRepository,
    apiBase: '/api/v1/feedback',
    // Feedback KHÔNG có cột tiêu đề - mã phiếu là thứ nhận diện phiếu ở khu
    // quản trị, nên nó đóng vai trò tiêu đề ở đây.
    hydrate: row => ({
      title: row.ticket_number || null,
      subtitle: row.category || null,
      ownerId: row.user_id || null,
      status: row.status || null
    })
  },
  {
    entityType: 'contact',
    label: 'Contact Request',
    plural: 'Contact Requests',
    repository: contactRepository,
    apiBase: '/api/v1/contact',
    hydrate: row => ({
      title: row.subject || row.ticket_number || null,
      subtitle: row.ticket_number || null,
      ownerId: row.user_id || null,
      status: row.status || null
    })
  },
  {
    entityType: 'announcement',
    label: 'Announcement',
    plural: 'Announcements',
    repository: announcementRepository,
    apiBase: '/api/v1/announcements',
    hydrate: row => ({
      title: row.title || null,
      subtitle: row.type || null,
      ownerId: row.sender_id || null,
      status: row.status || null
    })
  },
  {
    entityType: 'contest',
    label: 'Contest',
    plural: 'Contests',
    repository: contestRepository,
    apiBase: '/api/v1/contests',
    hydrate: row => ({
      title: row.title || null,
      subtitle: row.slug || null,
      ownerId: row.author_id || null,
      status: row.status || null
    })
  },
  {
    entityType: 'contest_entry',
    label: 'Contest Entry',
    plural: 'Contest Entries',
    repository: contestSubmissionRepository,
    apiBase: '/api/v1/contest-entries',
    hydrate: row => ({
      title: row.title || null,
      subtitle: row.contest_id || null,
      ownerId: row.user_id || null,
      status: row.status || null
    })
  },
  {
    entityType: 'membership_plan',
    label: 'Membership Plan',
    plural: 'Membership Plans',
    repository: membershipPlanRepository,
    apiBase: '/api/v1/membership/plans',
    // Gói KHÔNG có chủ sở hữu: nó là sản phẩm của website, không của người dùng.
    hydrate: row => ({
      title: row.name || null,
      subtitle: row.slug || null,
      ownerId: null,
      status: row.visibility || null
    })
  }
];

/**
 * KHẢ NĂNG VÒNG ĐỜI CỦA TỪNG MODULE (Epic 1, Sprint C Phần 2.5, Nhiệm vụ 6).
 *
 * Đây là DỮ LIỆU KIỂM KÊ, KHÔNG phải quy tắc nghiệp vụ mới. Mỗi cờ trả lời đúng
 * một câu hỏi kiểm chứng được:
 *
 *      "Adapter của Sprint B có hỗ trợ thao tác này, VÀ hôm nay có đường HTTP
 *       nào gọi tới nó không?"
 *
 * Phải là CẢ HAI. Chỉ adapter hỗ trợ thôi thì chưa đủ: recipe, tip, rule và
 * contest đều khai báo supportedStates có ARCHIVED, nhưng không module nào trong
 * bốn cái đó có route để kích hoạt - một nút "Lưu trữ" dựng theo cờ đó sẽ gọi
 * vào hư không. Vì vậy `archive` chỉ bật cho FAQ và Membership Plan, và con số
 * đó khớp đúng với những gì hàng đợi Archived thực sự nhìn thấy.
 *
 * ĐÂY KHÔNG PHẢI LỜI HỨA THAO TÁC SẼ THÀNH CÔNG. Adapter vẫn là nơi phán quyết
 * cuối cùng lúc thực thi - một cuộc thi đang chạy vẫn bị chặn purge dù purge bật
 * ở đây. Sao chép quy tắc của adapter lên bảng này sẽ tạo ra nơi thứ hai cùng
 * quyết định một việc, đúng thứ Sprint B đã tránh.
 *
 * Sáu cờ, luôn đủ sáu cho mọi module - xem permission.dto.
 */
const CAPABILITIES = Object.freeze({
  //                   trash  restore  archive  purge  bulk   approve
  recipe: cap(true, true, false, true, false, false),
  tip: cap(true, true, false, true, false, false),
  rule: cap(true, true, false, true, true, false),
  faq: cap(true, true, true, true, true, false),
  faq_question: cap(true, true, false, false, true, false),
  feedback: cap(true, true, false, false, true, false),
  contact: cap(true, true, false, false, true, false),
  announcement: cap(true, true, false, true, false, true),
  contest: cap(true, true, false, true, true, false),
  contest_entry: cap(true, true, false, false, false, true),
  // Gói thành viên KHÔNG có Thùng rác: lưu trữ CHÍNH LÀ cơ chế xoá mềm của nó
  // (Sprint B Phần 3.6). Purge bị adapter chặn tuyệt đối - một gói đã có người
  // mua không được phép biến mất khỏi lịch sử thanh toán.
  membership_plan: cap(false, true, true, false, false, false)
});

function cap(trash, restore, archive, purge, bulk, approve) {
  return Object.freeze({ trash, restore, archive, purge, bulk, approve });
}

// Hàm nạp hàng loạt mà mọi repository phải cung cấp. Đặt tên thành hằng số để
// vòng kiểm tra bên dưới và tầng hydration không viết lại chuỗi này hai lần.
const BATCH_LOADER = 'findByIdsIncludingDeleted';

/**
 * Kiểm tra ngay lúc nạp module: repository nào thiếu hàm nạp hàng loạt thì hỏng
 * NGAY khi server khởi động, chứ không phải lúc admin mở hàng đợi. Đây là loại
 * lỗi chỉ lộ ra ở đúng một trang, nên phải bắt sớm.
 */
for (const entry of MODULES) {
  if (typeof entry.repository?.[BATCH_LOADER] !== 'function') {
    throw new Error(
      `moderationRegistry: repository of '${entry.entityType}' is missing ${BATCH_LOADER}(ids).`
    );
  }
  if (typeof entry.hydrate !== 'function') {
    throw new Error(`moderationRegistry: '${entry.entityType}' is missing hydrate(row).`);
  }
  // Thiếu khai báo khả năng thì Permission DTO sẽ lặng lẽ trả về "không được
  // gì", và giao diện sẽ hiện một module không có nút nào mà không báo lỗi. Hỏng
  // ngay lúc khởi động rõ ràng hơn nhiều.
  if (!CAPABILITIES[entry.entityType]) {
    throw new Error(`moderationRegistry: '${entry.entityType}' has no capability declaration.`);
  }
  entry.capabilities = CAPABILITIES[entry.entityType];
  Object.freeze(entry);
}

const BY_TYPE = new Map(MODULES.map(m => [m.entityType, m]));

class ModerationRegistry {
  constructor() {
    this.BATCH_LOADER = BATCH_LOADER;
  }

  /** Mọi entity_type đang được Moderation Center phục vụ. */
  entityTypes() {
    return MODULES.map(m => m.entityType);
  }

  all() {
    return MODULES.slice();
  }

  has(entityType) {
    return BY_TYPE.has(entityType);
  }

  /**
   * Tra một module. Trả về null khi không biết - KHÔNG ném lỗi.
   *
   * Cố ý: lifecycle_events không có khoá ngoại (Sprint B, để purge một tài khoản
   * không xoá trắng nhật ký), nên một entity_type lạ - hoặc của module đã gỡ - là
   * chuyện có thể xảy ra thật. Hàng đợi phải hiển thị được dòng đó dưới dạng mục
   * không tra được, thay vì gãy cả trang.
   */
  get(entityType) {
    return BY_TYPE.get(entityType) || null;
  }

  labelOf(entityType) {
    return BY_TYPE.get(entityType)?.label || entityType;
  }

  /** Khả năng khai báo của một module. Null khi không biết module đó. */
  capabilitiesOf(entityType) {
    return BY_TYPE.get(entityType)?.capabilities || null;
  }

  /**
   * Lọc danh sách entity_type theo phạm vi người xem.
   *
   * Nhận `allowed = null` nghĩa là không giới hạn. Phân quyền do tầng trên quyết
   * (Sprint A Quyết định 9: engine và các tầng dưới không tự suy ra quyền) - ở
   * đây chỉ là phép giao trên danh sách.
   */
  resolveScope(allowed = null) {
    if (!allowed || !allowed.length) return this.entityTypes();
    return this.entityTypes().filter(t => allowed.includes(t));
  }
}

module.exports = new ModerationRegistry();
