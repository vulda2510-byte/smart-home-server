'use strict';

const { LifecycleAdapter, LifecycleDecision } = require('./lifecycleAdapter');
const { TEMPLATES } = require('./deleteStrategy');
const ruleRepository = require('../repositories/rule.repository');
const { LifecycleEvent } = require('../models');

/**
 * RULE LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.1).
 *
 * Nơi DUY NHẤT chứa quy tắc nghiệp vụ vòng đời của module Rule. Engine không
 * biết "quy định" là gì; nó chỉ chuyển trạng thái và phát sự kiện.
 *
 * NHÓM A - SIMPLE DELETE (Sprint B Phần 1):
 * Quy định là nội dung THAM CHIẾU do quản trị viên tự viết. Người xoá đã là cấp
 * cao nhất nên một bước "chờ duyệt" chẳng duyệt gì cả; lưới an toàn là Thùng rác
 * và nút Khôi phục, không phải một khoảng đếm ngược. Vì thế dùng thẳng
 * TEMPLATES.SIMPLE của Sprint B - KHÔNG có chiến lược riêng cho module này.
 *
 * TRỤC XUẤT BẢN LẤY TỪ CỘT SẴN CÓ: `rules.published` là BOOLEAN. Adapter dịch
 * nó sang từ vựng chung thay vì thêm một cột thứ hai nói cùng một điều.
 */

// published (BOOLEAN) -> từ vựng trục xuất bản dùng chung.
const PUBLICATION = LifecycleEvent.PUBLICATION_STATES;

class RuleLifecycleAdapter extends LifecycleAdapter {
  constructor() {
    super('rule', {
      strategy: TEMPLATES.SIMPLE,
      supportedStates: [
        LifecycleEvent.LIFECYCLE_STATES.ACTIVE,
        LifecycleEvent.LIFECYCLE_STATES.ARCHIVED,
        LifecycleEvent.LIFECYCLE_STATES.DELETE_APPROVED,
        LifecycleEvent.LIFECYCLE_STATES.TRASH,
        LifecycleEvent.LIFECYCLE_STATES.PURGED
      ]
    });
  }

  /**
   * Nạp CẢ dòng đã xoá mềm.
   *
   * Bắt buộc: khôi phục và xoá vĩnh viễn chỉ tác động lên những dòng đang nằm
   * trong Thùng rác, mà chúng đều đã có deleted_at - truy vấn thường không bao
   * giờ nhìn thấy chúng.
   */
  async load(id) {
    return ruleRepository.findByIdIncludingDeleted(id);
  }

  // eslint-disable-next-line class-methods-use-this
  readStates(entity) {
    if (!entity) return { publicationState: null, lifecycleState: null };
    return {
      publicationState: entity.published ? PUBLICATION.PUBLISHED : PUBLICATION.DRAFT,
      lifecycleState: entity.lifecycle_state || LifecycleEvent.LIFECYCLE_STATES.ACTIVE
    };
  }

  /**
   * Ghi trạng thái mới vào bảng `rules`.
   *
   * `deleted_at` đi kèm trục vòng đời chứ không tách rời: vào Thùng rác thì xoá
   * mềm, khôi phục thì bỏ xoá mềm. Nhờ vậy MỌI truy vấn công khai sẵn có (đều
   * là paranoid) tự động đúng mà không phải sửa một câu nào.
   */
  async applyState(entity, patch, context, options = {}) {
    const target = patch.lifecycle_state;
    const states = LifecycleEvent.LIFECYCLE_STATES;
    const update = { lifecycle_state: target };

    if (context.permission.actorId) update.updated_by = context.permission.actorId;

    // Trục xuất bản chỉ đổi khi engine yêu cầu rõ ràng - khôi phục KHÔNG tự
    // đăng lại một quy định từng là bản nháp.
    if (patch.publication_state) {
      update.published = patch.publication_state === PUBLICATION.PUBLISHED;
    }

    if (target === states.TRASH) {
      await ruleRepository.applyLifecycle(entity, update, options);
      await ruleRepository.softDelete(entity.id, options);
      return entity;
    }

    if (target === states.ACTIVE || target === states.ARCHIVED) {
      // Ra khỏi Thùng rác: bỏ cờ xoá mềm trước rồi mới ghi trạng thái.
      if (entity.deleted_at) await ruleRepository.restoreRow(entity.id, options);
      update.purge_after = null;
      await ruleRepository.applyLifecycle(entity, update, options);
      return entity;
    }

    if (target === states.PURGED) {
      // Xoá THẬT. Dấu vết duy nhất còn lại là dòng lifecycle_event.
      await ruleRepository.hardDelete(entity.id, options);
      return entity;
    }

    await ruleRepository.applyLifecycle(entity, update, options);
    return entity;
  }

  // ------------------------------------------------------------------
  // Quy tắc nghiệp vụ - CHỈ ở đây
  // ------------------------------------------------------------------

  /**
   * Quy định đang được FAQ trỏ tới thì CẢNH BÁO, KHÔNG CHẶN.
   *
   * Liên kết Rule <-> FAQ (Sprint 8) là con trỏ MỀM: FAQ ghi `related_rule_type`
   * chứ không ghi id của một quy định cụ thể. Mất một quy định chỉ làm khối
   * "Related Rules" ngắn đi, không làm hỏng trang nào. Chặn xoá vì một liên kết
   * mềm sẽ nghiêm khắc hơn cả mô hình dữ liệu.
   *
   * Số FAQ liên quan đi vào metadata để nhật ký kiểm toán ghi lại điều quản trị
   * viên đáng lẽ nên biết lúc bấm nút.
   */
  async beforeDelete(entity, context) {
    if (!entity) return LifecycleDecision.deny('Rule not found.', 'not_found');

    const related = await ruleRepository.countRelatedFaqs(entity.type);
    context.metadata = { ...(context.metadata || {}), relatedFaqCount: related };
    return LifecycleDecision.allow();
  }

  /**
   * Khôi phục một quy định luôn đưa nó về BẢN NHÁP nếu nó từng được xuất bản.
   *
   * KHÔNG phải quy tắc ở đây mà là quyết định của service: adapter chỉ xác nhận
   * dòng còn khôi phục được. Xem ruleService.restore.
   */
  async beforeRestore(entity) {
    if (!entity) return LifecycleDecision.deny('Rule not found.', 'not_found');
    if (entity.lifecycle_state !== LifecycleEvent.LIFECYCLE_STATES.TRASH
      && entity.lifecycle_state !== LifecycleEvent.LIFECYCLE_STATES.ARCHIVED) {
      return LifecycleDecision.deny('This rule is not in the Trash.', 'not_in_trash');
    }
    return LifecycleDecision.allow();
  }

  /** Chỉ được xoá vĩnh viễn thứ ĐÃ nằm trong Thùng rác. */
  async beforePurge(entity) {
    if (!entity) return LifecycleDecision.deny('Rule not found.', 'not_found');
    if (entity.lifecycle_state !== LifecycleEvent.LIFECYCLE_STATES.TRASH) {
      return LifecycleDecision.deny(
        'Move this rule to the Trash before deleting it permanently.',
        'not_in_trash'
      );
    }
    return LifecycleDecision.allow();
  }
}

module.exports = new RuleLifecycleAdapter();
