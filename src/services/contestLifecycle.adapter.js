'use strict';

const { LifecycleAdapter, LifecycleDecision } = require('./lifecycleAdapter');
const { TEMPLATES } = require('./deleteStrategy');
const contestRepository = require('../repositories/contest.repository');
const { LifecycleEvent, Contest } = require('../models');

/**
 * CONTEST LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.6).
 *
 * ============================================================
 * BA TRỤC, KHÔNG ĐƯỢC TRỘN
 * ============================================================
 *   status          upcoming / ongoing / closed  -> GIAI ĐOẠN (nghiệp vụ)
 *   publish_status  draft / published            -> XUẤT BẢN
 *   lifecycle_state active / trash / purged      -> TỒN TẠI
 *
 * Đề bài nói thẳng: "Contest Running != Lifecycle Trash". Một cuộc thi đang
 * diễn ra vẫn có thể bị xoá (hành vi hiện có), và việc nó đang diễn ra KHÔNG
 * BAO GIỜ tự nghĩa là đã xoá.
 *
 * ============================================================
 * VÀO THÙNG RÁC KHÔNG ĐỘNG TỚI GÌ CỦA NGƯỜI KHÁC
 * ============================================================
 * Bài dự thi, bản ghi trao giải, danh mục, bình luận, lượt thích: KHÔNG cái nào
 * bị đụng. Đề bài đặt "relationship preservation takes priority over cleanup",
 * và một cuộc thi thường chứa bài dự thi của hàng chục người khác.
 *
 * ============================================================
 * XOÁ VĨNH VIỄN BỊ CHẶN KHI CÒN BÀI DỰ THI HOẶC BẢNG VÀNG
 * ============================================================
 * Đây là quy tắc MỚI, và nó bảo vệ một năng lực MỚI. Trước Epic 1 không có
 * đường xoá vĩnh viễn nào cho cuộc thi, nên đây không phải "bịa thêm luật cho
 * hành vi cũ" - đây đúng là điều Contest Integrity Rules yêu cầu: "A running
 * contest must not become purgeable simply because Lifecycle exists" và
 * "Hall of Fame must remain intact".
 *
 * Cơ sở dữ liệu cho thấy vì sao không thể nới:
 *   contest_submissions.contest_id -> ON DELETE CASCADE
 *   contest_winners.contest_id     -> ON DELETE CASCADE
 * Một lệnh xoá cứng cuộc thi sẽ CUỐN THEO toàn bộ bài dự thi và cả bảng vàng,
 * mà contest_winners thậm chí không có xoá mềm để lùi lại.
 */

const STATES = LifecycleEvent.LIFECYCLE_STATES;
const PUB = LifecycleEvent.PUBLICATION_STATES;

class ContestLifecycleAdapter extends LifecycleAdapter {
  constructor() {
    super('contest', {
      strategy: TEMPLATES.SIMPLE,
      supportedStates: [STATES.ACTIVE, STATES.ARCHIVED, STATES.DELETE_APPROVED, STATES.TRASH, STATES.PURGED]
    });
  }

  async load(id) {
    return contestRepository.findByIdIncludingDeleted(id);
  }

  // eslint-disable-next-line class-methods-use-this
  readStates(entity) {
    if (!entity) return { publicationState: null, lifecycleState: null };
    return {
      // CHỈ publish_status được dịch. `status` (giai đoạn) không thuộc trục nào
      // của nền tảng và được ghi vào metadata thay vì trộn vào trạng thái.
      publicationState: entity.publish_status === Contest.PUBLISH_STATUS.PUBLISHED
        ? PUB.PUBLISHED
        : PUB.DRAFT,
      lifecycleState: entity.lifecycle_state || STATES.ACTIVE
    };
  }

  async applyState(entity, patch, context, options = {}) {
    const target = patch.lifecycle_state;
    const update = { lifecycle_state: target };

    if (target === STATES.TRASH) {
      await contestRepository.saveLifecycleState(entity, update, options);
      await contestRepository.softDelete(entity.id, options);
      return entity;
    }

    if (target === STATES.ACTIVE || target === STATES.ARCHIVED) {
      if (entity.deleted_at) await contestRepository.restoreRow(entity.id, options);
      update.purge_after = null;
      // Khôi phục KHÔNG tự xuất bản lại và KHÔNG đổi giai đoạn cuộc thi.
      await contestRepository.saveLifecycleState(entity, update, options);
      return entity;
    }

    if (target === STATES.PURGED) {
      await contestRepository.hardDelete(entity.id, options);
      return entity;
    }

    await contestRepository.saveLifecycleState(entity, update, options);
    return entity;
  }

  // ------------------------------------------------------------------
  // Quy tắc nghiệp vụ
  // ------------------------------------------------------------------

  /**
   * Xoá (-> Thùng rác) KHÔNG có điều kiện giai đoạn, và đó là CHỦ Ý.
   *
   * contestService.delete() hôm nay chỉ kiểm tra quyền sở hữu: tác giả xoá được
   * cuộc thi ở bất kỳ giai đoạn nào. Thêm một điều kiện ở đây sẽ là đổi hành vi
   * đang chạy - thứ Phần 3.6 cấm. Thùng rác cũng không phá gì: mọi quan hệ còn
   * nguyên và khôi phục được.
   *
   * Bối cảnh vẫn được ghi lại đầy đủ để nhật ký nói được điều mà người bấm nút
   * đáng lẽ nên biết.
   */
  async beforeDelete(entity, context) {
    if (!entity) return LifecycleDecision.deny('Contest not found.', 'not_found');

    const relations = await contestRepository.countRelations(entity.id);
    context.metadata = {
      ...(context.metadata || {}),
      phase: entity.status,
      publishStatus: entity.publish_status,
      authorId: entity.author_id,
      relations
    };
    return LifecycleDecision.allow();
  }

  async beforeArchive(entity) {
    if (!entity) return LifecycleDecision.deny('Contest not found.', 'not_found');
    return LifecycleDecision.allow();
  }

  async beforeRestore(entity) {
    if (!entity) return LifecycleDecision.deny('Contest not found.', 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH && entity.lifecycle_state !== STATES.ARCHIVED) {
      return LifecycleDecision.deny('This contest is not in the Trash.', 'not_in_trash');
    }
    return LifecycleDecision.allow();
  }

  /**
   * XOÁ VĨNH VIỄN - ba lớp chặn, theo thứ tự nghiêm ngặt dần.
   */
  async beforePurge(entity, context) {
    if (!entity) return LifecycleDecision.deny('Contest not found.', 'not_found');

    if (entity.lifecycle_state !== STATES.TRASH) {
      return LifecycleDecision.deny(
        'Move this contest to the Trash before deleting it permanently.',
        'not_in_trash'
      );
    }

    const relations = await contestRepository.countRelations(entity.id);

    // 1. BẢNG VÀNG - không bao giờ được mất, kể cả khi cuộc thi bị xoá.
    if (relations.winners > 0) {
      return LifecycleDecision.deny(
        `This contest has ${relations.winners} Hall of Fame record(s). It can stay in the `
        + 'Trash, but it cannot be deleted permanently.',
        'has_winners'
      );
    }

    // 2. BÀI DỰ THI CỦA NGƯỜI KHÁC - xoá cứng sẽ cuốn theo tất cả.
    if (relations.entries > 0) {
      return LifecycleDecision.deny(
        `This contest holds ${relations.entries} entr(y/ies) from participants. `
        + 'Permanently deleting it would remove their work.',
        'has_entries'
      );
    }

    // 3. CUỘC THI ĐANG DIỄN RA - đúng yêu cầu Contest Integrity Rules.
    if (entity.status === Contest.STATUS.ONGOING) {
      return LifecycleDecision.deny(
        'A running contest cannot be deleted permanently.',
        'contest_running'
      );
    }

    context.metadata = { ...(context.metadata || {}), willDelete: relations };
    return LifecycleDecision.allow();
  }
}

module.exports = new ContestLifecycleAdapter();
