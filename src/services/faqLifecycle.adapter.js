'use strict';

const { LifecycleAdapter, LifecycleDecision } = require('./lifecycleAdapter');
const { TEMPLATES } = require('./deleteStrategy');
const faqRepository = require('../repositories/faq.repository');
const { LifecycleEvent, FAQ } = require('../models');

/**
 * FAQ LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.1).
 *
 * NHÓM A - SIMPLE DELETE, dùng thẳng TEMPLATES.SIMPLE như Rule.
 *
 * TRỤC XUẤT BẢN LẤY TỪ `faqs.status` (draft / published / hidden). Không thêm
 * cột `publication_state`: sẽ thành nguồn sự thật thứ hai cho cùng một thông
 * tin, trong khi mọi truy vấn công khai đang lọc theo `status`.
 *
 * 'archived' LÀ TRẠNG THÁI VÒNG ĐỜI ĐỨNG NHẦM CHỖ - nó nằm trong cột status vì
 * lịch sử, còn về bản chất nó thuộc trục tồn tại. Adapter giữ HAI BÊN KHỚP
 * NHAU: khi vòng đời sang 'archived' thì status cũng thành 'archived', và ngược
 * lại. Nhờ vậy trang quản trị, bộ lọc và thống kê sẵn có không đổi một dòng nào,
 * còn engine vẫn là nơi cầm quyền.
 */

const PUB = LifecycleEvent.PUBLICATION_STATES;
const STATES = LifecycleEvent.LIFECYCLE_STATES;

/**
 * status -> từ vựng trục xuất bản dùng chung.
 * 'archived' quy về 'draft' vì FAQ.STATUS_FLOW cho phép archived -> draft: đó là
 * trạng thái xuất bản mà một mục lưu trữ sẽ quay về.
 */
const STATUS_TO_PUBLICATION = {
  draft: PUB.DRAFT,
  published: PUB.PUBLISHED,
  hidden: PUB.HIDDEN,
  archived: PUB.DRAFT
};

class FaqLifecycleAdapter extends LifecycleAdapter {
  constructor() {
    super('faq', {
      strategy: TEMPLATES.SIMPLE,
      supportedStates: [
        STATES.ACTIVE, STATES.ARCHIVED, STATES.DELETE_APPROVED, STATES.TRASH, STATES.PURGED
      ]
    });
  }

  /** Nạp cả dòng đã xoá mềm - Thùng rác và khôi phục chỉ làm việc với chúng. */
  async load(id) {
    return faqRepository.findByIdIncludingDeleted(id);
  }

  // eslint-disable-next-line class-methods-use-this
  readStates(entity) {
    if (!entity) return { publicationState: null, lifecycleState: null };
    return {
      publicationState: STATUS_TO_PUBLICATION[entity.status] || PUB.DRAFT,
      lifecycleState: entity.lifecycle_state || STATES.ACTIVE
    };
  }

  async applyState(entity, patch, context, options = {}) {
    const target = patch.lifecycle_state;
    const update = { lifecycle_state: target };

    if (context.permission.actorId) update.updated_by = context.permission.actorId;

    if (target === STATES.TRASH) {
      await faqRepository.applyLifecycle(entity, update, options);
      await faqRepository.softDelete(entity.id, options);
      return entity;
    }

    if (target === STATES.ARCHIVED) {
      // Giữ cột status khớp với trục vòng đời - xem chú thích đầu tệp.
      update.status = FAQ.STATUS.ARCHIVED;
      if (entity.deleted_at) await faqRepository.restoreRow(entity.id, options);
      update.purge_after = null;
      await faqRepository.applyLifecycle(entity, update, options);
      return entity;
    }

    if (target === STATES.ACTIVE) {
      if (entity.deleted_at) await faqRepository.restoreRow(entity.id, options);
      update.purge_after = null;
      /**
       * Ra khỏi Thùng rác / Lưu trữ, một mục KHÔNG BAO GIỜ tự lên trang công
       * khai: nếu status còn là 'archived' thì đưa về 'draft' để quản trị viên
       * chủ động đăng lại. Khôi phục mà tự xuất bản là cách nhanh nhất để một
       * nội dung đã bị gỡ bất ngờ quay lại trước mặt người dùng.
       */
      if (entity.status === FAQ.STATUS.ARCHIVED) update.status = FAQ.STATUS.DRAFT;
      await faqRepository.applyLifecycle(entity, update, options);
      return entity;
    }

    if (target === STATES.PURGED) {
      await faqRepository.hardDelete(entity.id, options);
      return entity;
    }

    await faqRepository.applyLifecycle(entity, update, options);
    return entity;
  }

  // ------------------------------------------------------------------
  // Quy tắc nghiệp vụ - CHỈ ở đây
  // ------------------------------------------------------------------

  /**
   * FAQ sinh ra từ Question Queue và ĐANG CHỜ DUYỆT thì không được xoá.
   *
   * Sprint 8 Phần 2 tạo bản nháp tự động khi một câu hỏi đạt ngưỡng, với đúng
   * câu trả lời "This topic is currently under review by our support team." Xoá
   * bản nháp đó sẽ khiến câu hỏi gốc chờ mãi: nó đã được đánh dấu "đã chuyển
   * thành FAQ" nên ngưỡng sẽ không bao giờ kích hoạt lần nữa.
   */
  async beforeDelete(entity, context) {
    if (!entity) return LifecycleDecision.deny('FAQ not found.', 'not_found');

    if (entity.source_question_id && entity.status === FAQ.STATUS.DRAFT) {
      return LifecycleDecision.deny(
        'This FAQ was created automatically from the Question Queue and is still '
        + 'awaiting review. Publish or archive it instead of deleting it.',
        'auto_draft_pending'
      );
    }

    context.metadata = {
      ...(context.metadata || {}),
      status: entity.status,
      fromQuestionQueue: !!entity.source_question_id
    };
    return LifecycleDecision.allow();
  }

  async beforeArchive(entity) {
    if (!entity) return LifecycleDecision.deny('FAQ not found.', 'not_found');
    return LifecycleDecision.allow();
  }

  async beforeRestore(entity) {
    if (!entity) return LifecycleDecision.deny('FAQ not found.', 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH && entity.lifecycle_state !== STATES.ARCHIVED) {
      return LifecycleDecision.deny('This FAQ is not in the Trash.', 'not_in_trash');
    }
    return LifecycleDecision.allow();
  }

  async beforePurge(entity) {
    if (!entity) return LifecycleDecision.deny('FAQ not found.', 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH) {
      return LifecycleDecision.deny(
        'Move this FAQ to the Trash before deleting it permanently.',
        'not_in_trash'
      );
    }

    /**
     * Không xoá vĩnh viễn một FAQ mà Question Queue đang trỏ tới.
     *
     * faq_questions.converted_faq_id là khoá thật; xoá cứng hàng được trỏ sẽ
     * làm đứt liên kết "câu hỏi này đã trở thành FAQ kia" trong hàng chờ.
     */
    const linked = await faqRepository.countQuestionsConvertedTo(entity.id);
    if (linked > 0) {
      return LifecycleDecision.deny(
        `${linked} question(s) in the queue point to this FAQ. It can stay in the `
        + 'Trash, but it cannot be deleted permanently.',
        'question_queue_link'
      );
    }
    return LifecycleDecision.allow();
  }
}

module.exports = new FaqLifecycleAdapter();
