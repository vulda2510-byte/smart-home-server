'use strict';

/**
 * SỔ ĐĂNG KÝ HÀNH ĐỘNG VÒNG ĐỜI (Epic 1, Sprint C Phần 5).
 *
 * moderationRegistry trả lời "module này LÀ GÌ và ĐƯỢC PHÉP làm gì" (phía đọc).
 * Tệp này trả lời đúng một câu còn lại: "GỌI VÀO ĐÂU để thực hiện hành động đó"
 * (phía ghi). Hai câu hỏi khác nhau nên tách thành hai bảng, và moderationRegistry
 * không bị đụng tới.
 *
 * Khoảng trống này đã được ghi nhận ở cuối Sprint C Phần 4: hợp đồng đóng băng
 * mang `permissions` và `module.apiBase` nhưng KHÔNG mô tả cách thực thi, nên
 * giao diện phải tự giữ một bảng transport. Bảng dưới đây là bản phía máy chủ
 * của đúng khoảng trống ấy.
 *
 * BA ĐIỀU TỆP NÀY KHÔNG LÀM:
 *
 *   1. KHÔNG quyết định ai được làm gì. Quyền vẫn do moderationRegistry khai báo
 *      và do chính service của module kiểm tra lại lúc thực thi.
 *   2. KHÔNG chứa quy tắc nghiệp vụ của module nào. Cuộc thi đang chạy có được
 *      purge không, bài đã đoạt giải có được xoá không - adapter quyết, không
 *      phải ở đây.
 *   3. KHÔNG gọi thẳng repository, engine hay SQL. Mọi lối đi đều qua SERVICE của
 *      module, nên adapter và engine luôn nằm trên đường đi.
 *
 * `service` nạp LƯỜI (gọi require lúc dùng, không lúc nạp module). Sổ đăng ký
 * này được nạp từ tầng route; nạp thẳng 11 service ở thời điểm đó là cách tạo ra
 * một vòng phụ thuộc mà không ai thấy cho tới khi thêm module thứ 12.
 */

/**
 * Mở rộng `access` từ khuôn TỐI THIỂU của Moderation (userId, role, isAdmin -
 * xem moderation.controller.accessOf) thành khuôn ĐẦY ĐỦ mà mỗi service module
 * tự dựng qua middleware `attach*Access` của chính nó (isAuthenticated,
 * canAuthor, canSeeDrafts... - xem recipe.service.resolveViewerAccess).
 *
 * VÌ SAO CẦN HÀM NÀY - LỖI THẬT PHÁT HIỆN TRONG SPRINT C PHẦN 5:
 * Ở mọi API trước đó, một hành động một mục luôn đi qua route THẬT của module
 * (`PATCH /api/v1/tips/:id/restore`...), và route đó gắn sẵn `attachTipAccess`
 * nên service luôn nhận được khuôn đầy đủ. Bulk Actions là lần ĐẦU TIÊN mã phía
 * máy chủ gọi thẳng vào service của module mà không đi qua middleware đó, và
 * service lập tức từ chối vì thiếu `isAuthenticated`/`canAuthor` - không phải
 * do không đủ quyền, mà do object quyền không đủ hình dạng.
 *
 * Bản mở rộng chỉ áp dụng đúng phạm vi: bulk service GỌI TỪ ĐÂY luôn đứng sau
 * `moderationService.resolveScope()`, vốn đã ném 403 cho bất kỳ ai không phải
 * admin trước khi một mục nào được chạm tới. Nên "mở rộng thành khuôn admin đầy
 * đủ" ở đây không cấp thêm quyền nào - nó tái tạo ĐÚNG object mà mọi route thật
 * đã tự dựng cho chính người quản trị đó.
 */
function expandAccess(access) {
  const isAdmin = !!(access && access.isAdmin);
  return {
    ...access,
    isAuthenticated: true,
    isAdmin,
    canAuthor: isAdmin,
    canSeeDrafts: isAdmin,
    canViewPremium: isAdmin
  };
}

/** Khuôn gọi CHUẨN của Sprint B: service.<method>(id, access, options). */
function standard(method) {
  return (service, id, access, options) => service[method](id, access, options);
}

/**
 * Membership Plan lệch khuôn: `archivePlan(id, access, adminId, options)`.
 * Độ lệch này đã được ghi nhận từ Sprint C Phần 1 (module dùng POST trong khi
 * mọi module khác dùng PATCH). Sửa chữ ký của module là việc của một sprint
 * khác; ở đây chỉ mô tả đúng thứ đang có.
 */
function planMethod(method) {
  return (service, id, access, options) =>
    service[method](id, access, access && access.userId, options);
}

/**
 * entity_type -> { action -> { service, invoke } }
 *
 * Một hành động KHÔNG có mặt ở đây nghĩa là module không có đường thực thi cho
 * MỘT mục. Bulk service sẽ báo lỗi từng mục kèm lý do, chứ không âm thầm bỏ qua
 * và cũng không báo thành công giả.
 */
const ACTION_MAP = Object.freeze({
  recipe: {
    service: () => require('./recipe.service'),
    restore: standard('restore'),
    purge: standard('purge')
  },
  tip: {
    service: () => require('./tip.service'),
    restore: standard('restore'),
    purge: standard('purge')
  },
  rule: {
    service: () => require('./rule.service'),
    restore: standard('restore'),
    purge: standard('purge')
  },
  faq: {
    service: () => require('./faq.service'),
    restore: standard('restore'),
    purge: standard('purge'),
    // FAQ CÓ hàm lưu trữ đi qua vòng đời (faqService.archive) dù chưa có route
    // HTTP cho một mục - đó đúng là lý do Phần 4 phải làm mờ nút Archive. Ở đây
    // đường đi tồn tại, nên bulk archive dùng được.
    archive: standard('archive')
  },
  faq_question: {
    service: () => require('./faqQuestion.service'),
    restore: standard('restore')
    // KHÔNG có purge: câu hỏi hỗ trợ không bao giờ bị xoá vĩnh viễn
    // (Sprint A Quyết định 12).
  },
  feedback: {
    service: () => require('./feedback.service'),
    restore: standard('restore')
  },
  contact: {
    service: () => require('./contact.service'),
    restore: standard('restore')
  },
  announcement: {
    service: () => require('./announcement.service'),
    restore: standard('restore'),
    purge: standard('purge')
    // `announcementService.archive` đổi trạng thái NGHIỆP VỤ chứ không chạm trục
    // vòng đời, nên nó KHÔNG được đăng ký ở đây - đăng ký sẽ là trộn hai trục.
  },
  contest: {
    service: () => require('./contest.service'),
    restore: standard('restore'),
    purge: standard('purge')
  },
  contest_entry: {
    service: () => require('./contestSubmission.service'),
    restore: standard('restore')
  },
  membership_plan: {
    service: () => require('./membershipPlan.service'),
    restore: planMethod('restorePlan'),
    archive: planMethod('archivePlan')
  }
});

/** Mọi hành động hàng loạt mà ÍT NHẤT một module thực thi được. */
const SUPPORTED_ACTIONS = Object.freeze(
  [...new Set(
    Object.values(ACTION_MAP).flatMap(m => Object.keys(m).filter(k => k !== 'service'))
  )].sort()
);

class ModerationActionRegistry {
  get SUPPORTED_ACTIONS() {
    return SUPPORTED_ACTIONS;
  }

  /** Hành động này có đường thực thi cho module đó không. */
  supports(entityType, action) {
    const module = ACTION_MAP[entityType];
    return !!(module && typeof module[action] === 'function');
  }

  /** Các hành động module này thực thi được, thứ tự cố định. */
  actionsFor(entityType) {
    const module = ACTION_MAP[entityType];
    if (!module) return [];
    return SUPPORTED_ACTIONS.filter(a => typeof module[a] === 'function');
  }

  /**
   * Thực thi hành động cho MỘT mục.
   *
   * Ném lên nguyên vẹn lỗi của service (kèm `status` và `code`): lỗi từ chối của
   * adapter là KẾT QUẢ cần báo cho người dùng, không phải sự cố cần che đi.
   */
  async invoke(entityType, action, entityId, access, options = {}) {
    const module = ACTION_MAP[entityType];
    if (!module || typeof module[action] !== 'function') {
      const error = new Error(
        `'${action}' has no single-item implementation for '${entityType}'.`
      );
      error.status = 501;
      error.code = 'ACTION_NOT_IMPLEMENTED_FOR_MODULE';
      throw error;
    }
    return module[action](module.service(), entityId, expandAccess(access), options);
  }
}

module.exports = new ModerationActionRegistry();
