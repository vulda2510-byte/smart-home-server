'use strict';

const { LifecycleAdapter, LifecycleDecision } = require('./lifecycleAdapter');
const { TEMPLATES } = require('./deleteStrategy');
const tipRepository = require('../repositories/tip.repository');
const { LifecycleEvent, Tip } = require('../models');

/**
 * TIP LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.2).
 *
 * Module NỘI DUNG đầu tiên lên nền tảng. Nơi duy nhất chứa quy tắc nghiệp vụ
 * vòng đời của Tips; engine không biết "mẹo nấu ăn" là gì.
 *
 * CHIẾN LƯỢC: TEMPLATES.SIMPLE, dùng nguyên bản - không đếm ngược, không bước
 * duyệt, không chiến lược riêng (Bước 3 của đề bài).
 *
 * KHÁC RULES/FAQ Ở CHỖ TIP CÓ CHỦ SỞ HỮU: quyền là "chủ bài HOẶC admin", và
 * còn phải qua cổng `canAuthor` của gói thành viên. Nhưng adapter KHÔNG tự
 * quyết định quyền - service dựng sẵn kết quả rồi mới gọi engine (Sprint A
 * Quyết định 9). Ở đây chỉ có quy tắc NGHIỆP VỤ.
 *
 * TRỤC XUẤT BẢN LẤY TỪ `tips.status`. Không thêm cột thứ hai nói cùng một điều.
 */

const PUB = LifecycleEvent.PUBLICATION_STATES;
const STATES = LifecycleEvent.LIFECYCLE_STATES;

// tips.status -> từ vựng trục xuất bản dùng chung.
const STATUS_TO_PUBLICATION = {
  draft: PUB.DRAFT,
  published: PUB.PUBLISHED
};

class TipLifecycleAdapter extends LifecycleAdapter {
  constructor() {
    super('tip', {
      strategy: TEMPLATES.SIMPLE,
      supportedStates: [
        STATES.ACTIVE, STATES.ARCHIVED, STATES.DELETE_APPROVED, STATES.TRASH, STATES.PURGED
      ]
    });
  }

  /** Nạp cả bài đã xoá mềm - khôi phục và xoá vĩnh viễn chỉ làm việc với chúng. */
  async load(id) {
    return tipRepository.findByIdIncludingDeleted(id);
  }

  // eslint-disable-next-line class-methods-use-this
  readStates(entity) {
    if (!entity) return { publicationState: null, lifecycleState: null };
    return {
      publicationState: STATUS_TO_PUBLICATION[entity.status] || PUB.DRAFT,
      lifecycleState: entity.lifecycle_state || STATES.ACTIVE
    };
  }

  /**
   * Ghi trạng thái mới vào bảng `tips`.
   *
   * `deleted_at` đi kèm trục vòng đời: vào Thùng rác thì xoá mềm, ra khỏi Thùng
   * rác thì bỏ xoá mềm. Nhờ vậy MỌI truy vấn công khai sẵn có (đều là paranoid)
   * tự động đúng mà không phải sửa một câu nào.
   */
  async applyState(entity, patch, context, options = {}) {
    const target = patch.lifecycle_state;
    const update = { lifecycle_state: target };

    if (patch.publication_state) {
      update.status = patch.publication_state === PUB.PUBLISHED
        ? Tip.STATUS.PUBLISHED
        : Tip.STATUS.DRAFT;
    }

    if (target === STATES.TRASH) {
      await tipRepository.saveLifecycleState(entity, update, options);
      // CHỈ xoá mềm bài. Bảng nối tip_categories được giữ lại để khôi phục còn
      // đủ danh mục - xem chú thích ở tipRepository.softDelete.
      await tipRepository.softDelete(entity.id, options);
      return entity;
    }

    if (target === STATES.ACTIVE || target === STATES.ARCHIVED) {
      if (entity.deleted_at) await tipRepository.restoreRow(entity.id, options);
      update.purge_after = null;
      /**
       * Khôi phục KHÔNG tự đăng lại bài.
       *
       * Bài quay về đúng trạng thái xuất bản nó đang mang: một bản nháp vẫn là
       * bản nháp. Chủ bài chủ động đăng lại nếu muốn - tự xuất bản khi khôi phục
       * là cách nhanh nhất để một nội dung vừa bị gỡ bất ngờ quay lại trước mặt
       * người đọc.
       */
      await tipRepository.saveLifecycleState(entity, update, options);
      return entity;
    }

    if (target === STATES.PURGED) {
      // Tới đây mới dọn bảng nối: không còn đường quay lại nữa.
      await tipRepository.hardDeleteWithChildren(entity.id, options);
      return entity;
    }

    await tipRepository.saveLifecycleState(entity, update, options);
    return entity;
  }

  // ------------------------------------------------------------------
  // Quy tắc nghiệp vụ - CHỈ ở đây
  // ------------------------------------------------------------------

  /**
   * Bài NỔI BẬT phải được gỡ nhãn trước khi xoá.
   *
   * `is_featured` chỉ admin bật được, và một bài nổi bật đang nằm trên trang
   * chủ. Để chủ bài tự xoá nó đi trong im lặng nghĩa là một ô trống xuất hiện ở
   * chỗ dễ thấy nhất mà không ai chủ ý. Chặn ở đây, kèm câu chỉ dẫn thay vì chỉ
   * nói "không được".
   */
  async beforeDelete(entity, context) {
    if (!entity) return LifecycleDecision.deny('Tip not found.', 'not_found');

    if (entity.is_featured) {
      return LifecycleDecision.deny(
        'This tip is currently featured. Remove it from Featured Tips before deleting it.',
        'featured_tip'
      );
    }

    context.metadata = {
      ...(context.metadata || {}),
      status: entity.status,
      ownerId: entity.user_id
    };
    return LifecycleDecision.allow();
  }

  async beforeArchive(entity) {
    if (!entity) return LifecycleDecision.deny('Tip not found.', 'not_found');
    return LifecycleDecision.allow();
  }

  async beforeRestore(entity) {
    if (!entity) return LifecycleDecision.deny('Tip not found.', 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH && entity.lifecycle_state !== STATES.ARCHIVED) {
      return LifecycleDecision.deny('This tip is not in the Trash.', 'not_in_trash');
    }
    return LifecycleDecision.allow();
  }

  /**
   * Xoá vĩnh viễn chỉ được phép từ Thùng rác.
   *
   * Bản đồ chuyển trạng thái của engine cũng chỉ mở đúng lối trash -> purged,
   * nên đây là lớp thứ hai. Với một thao tác KHÔNG HOÀN TÁC ĐƯỢC thì hai lớp là
   * xứng đáng: nếu bản đồ có ngày được nới ra, quy tắc này vẫn đứng.
   */
  async beforePurge(entity) {
    if (!entity) return LifecycleDecision.deny('Tip not found.', 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH) {
      return LifecycleDecision.deny(
        'Move this tip to the Trash before deleting it permanently.',
        'not_in_trash'
      );
    }
    return LifecycleDecision.allow();
  }
}

module.exports = new TipLifecycleAdapter();
