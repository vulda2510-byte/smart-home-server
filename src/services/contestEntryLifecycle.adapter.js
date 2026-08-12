'use strict';

const { LifecycleAdapter, LifecycleDecision } = require('./lifecycleAdapter');
const { TEMPLATES } = require('./deleteStrategy');
const submissionRepository = require('../repositories/contestSubmission.repository');
const { LifecycleEvent } = require('../models');

/**
 * CONTEST ENTRY LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.6).
 *
 * `status` (pending / approved / rejected) là KẾT QUẢ DUYỆT, không phải vòng
 * đời - đề bài nói rõ "Contest Entry Approved / Rejected / Winner are NOT
 * lifecycle". Adapter không đụng vào cột đó ở bất kỳ bước nào.
 *
 * ============================================================
 * BÀI ĐÃ ĐOẠT GIẢI KHÔNG ĐƯỢC XOÁ
 * ============================================================
 * Đây là quy tắc MỚI và nó SỬA MỘT LỖI THẬT đã được báo cáo ở Sprint B Phần 1
 * (rủi ro R3) chứ không phải bịa thêm luật:
 *
 *   contest_winners.submission_id -> contest_submissions ON DELETE SET NULL
 *   contest_winners KHÔNG có deleted_at.
 *
 * Hôm nay contestSubmissionService.delete() chỉ kiểm tra quyền sở hữu. Người dự
 * thi vì thế xoá được chính bài ĐÃ ĐOẠT GIẢI của mình; dòng trao giải vẫn còn
 * nhưng phần include `submission` (bảng paranoid) trả về NULL, nên Hall of Fame
 * hiện một người thắng cuộc mà không còn tác phẩm - hỏng âm thầm, không báo lỗi.
 *
 * Contest Integrity Rules yêu cầu đúng cách xử lý này: "A winning entry must not
 * lose its winner relationship during Trash" và "If Lifecycle conflicts with
 * Contest business logic, the adapter must deny the transition and document the
 * reason".
 */

const STATES = LifecycleEvent.LIFECYCLE_STATES;
const PUB = LifecycleEvent.PUBLICATION_STATES;

// status duyệt bài -> từ vựng trục xuất bản dùng chung, CHỈ để ghi nhật ký.
const STATUS_TO_PUBLICATION = {
  pending: PUB.PENDING_REVIEW,
  approved: PUB.APPROVED,
  rejected: PUB.REJECTED
};

class ContestEntryLifecycleAdapter extends LifecycleAdapter {
  constructor() {
    super('contest_entry', {
      strategy: TEMPLATES.SIMPLE,
      // Không có PURGED: xem beforePurge.
      supportedStates: [STATES.ACTIVE, STATES.DELETE_APPROVED, STATES.TRASH]
    });
  }

  async load(id) {
    return submissionRepository.findByIdIncludingDeleted(id);
  }

  // eslint-disable-next-line class-methods-use-this
  readStates(entity) {
    if (!entity) return { publicationState: null, lifecycleState: null };
    return {
      publicationState: STATUS_TO_PUBLICATION[entity.status] || PUB.PENDING_REVIEW,
      lifecycleState: entity.lifecycle_state || STATES.ACTIVE
    };
  }

  /**
   * Vào Thùng rác = chỉ xoá mềm bài dự thi.
   *
   * Xoá mềm KHÔNG kích hoạt khoá ngoại SET NULL, nên dòng trao giải (nếu có)
   * vẫn giữ nguyên submission_id - quan hệ được bảo toàn đúng như đề bài yêu
   * cầu. Kết quả duyệt (`status`) cũng không bị đụng.
   */
  async applyState(entity, patch, context, options = {}) {
    const target = patch.lifecycle_state;
    const update = { lifecycle_state: target };

    if (target === STATES.TRASH) {
      await submissionRepository.saveLifecycleState(entity, update, options);
      await submissionRepository.softDelete(entity.id, options);
      return entity;
    }

    if (target === STATES.ACTIVE) {
      if (entity.deleted_at) await submissionRepository.restoreRow(entity.id, options);
      update.purge_after = null;
      await submissionRepository.saveLifecycleState(entity, update, options);
      return entity;
    }

    await submissionRepository.saveLifecycleState(entity, update, options);
    return entity;
  }

  // ------------------------------------------------------------------
  // Quy tắc nghiệp vụ
  // ------------------------------------------------------------------

  async beforeDelete(entity, context) {
    if (!entity) return LifecycleDecision.deny('Entry not found.', 'not_found');

    // BÀI ĐÃ ĐOẠT GIẢI: chặn. Xem chú thích đầu tệp - đây là bản vá cho R3.
    const winnerRecords = await submissionRepository.countWinnerRecords(entity.id);
    if (winnerRecords > 0) {
      return LifecycleDecision.deny(
        'This entry has won an award and appears in the Hall of Fame. Revoke the '
        + 'award before deleting the entry.',
        'winning_entry'
      );
    }

    context.metadata = {
      ...(context.metadata || {}),
      contestId: entity.contest_id,
      ownerId: entity.user_id,
      reviewStatus: entity.status
    };
    return LifecycleDecision.allow();
  }

  async beforeRestore(entity) {
    if (!entity) return LifecycleDecision.deny('Entry not found.', 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH) {
      return LifecycleDecision.deny('This entry is not in the Trash.', 'not_in_trash');
    }
    return LifecycleDecision.allow();
  }

  /**
   * TỪ CHỐI TUYỆT ĐỐI - không có nhánh nào trả về allow().
   *
   * Xoá cứng một bài dự thi làm khoá ngoại ON DELETE SET NULL cắt đứt liên kết
   * của bản ghi trao giải, mà contest_winners không có xoá mềm để lùi lại. Bài
   * dự thi cũng là tác phẩm của người tham gia, không phải của chủ cuộc thi.
   */
  // eslint-disable-next-line class-methods-use-this
  async beforePurge() {
    return LifecycleDecision.deny(
      'Contest entries are never deleted permanently. They stay linked to their '
      + 'contest and to any award they received.',
      'entry_never_purged'
    );
  }
}

module.exports = new ContestEntryLifecycleAdapter();
