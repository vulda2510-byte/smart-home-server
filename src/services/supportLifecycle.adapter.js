'use strict';

const { LifecycleAdapter, LifecycleDecision } = require('./lifecycleAdapter');
const { TEMPLATES } = require('./deleteStrategy');
const { LifecycleEvent } = require('../models');

/**
 * SUPPORT LIFECYCLE ADAPTERS (Epic 1, Sprint B Phần 3.4).
 *
 * Ba module Hỗ trợ - Feedback, Contact, FAQ Question - có CÙNG hình dạng vòng
 * đời, nên chúng dùng chung một lớp cơ sở ở đây thay vì ba tệp chép đi chép
 * lại. Phần khác nhau (quy tắc riêng của Question Queue) nằm ở lớp con.
 *
 * ======================================================================
 * LUẬT QUAN TRỌNG NHẤT: KHÔNG BAO GIỜ XOÁ VĨNH VIỄN
 * ======================================================================
 *
 * Sprint A Quyết định 12 chốt: vòng đời tối đa của phiếu hỗ trợ là
 * Archive -> Trash. Lý do nằm ngay trong dữ liệu chứ không phải sở thích:
 *
 *   1. MÃ PHIẾU. Cả ba module cấp mã (FB- / CT- / QN-) bằng cách đếm CẢ dòng đã
 *      xoá mềm (paranoid: false), để một mã đã phát ra không bao giờ được dùng
 *      lại. Xoá thật một dòng là trả mã đó về, và hai phiếu khác nhau trong hai
 *      năm khác nhau sẽ mang cùng một số.
 *   2. LỊCH SỬ. support_events trỏ tới phiếu bằng (ticket_type, ticket_id) và
 *      KHÔNG có khoá ngoại, nên không gì dọn nó hộ. Xoá phiếu là để lại một
 *      timeline mồ côi - hoặc tệ hơn, một lịch sử trả lời không còn phiếu.
 *
 * Đề bài Phần 3.4 mô tả luồng chung có bước Purge và yêu cầu dùng nguyên
 * TEMPLATES.SIMPLE. Cả hai điều đó được tôn trọng: chiến lược KHÔNG bị sửa,
 * lệnh cấm nằm ở beforePurge - đúng nơi Sprint B Phần 1 đã chỉ định ("hard deny
 * in the adapter, not a Control Center default"). Nhờ vậy không một thay đổi
 * cấu hình nào bật lại được nó.
 */

const STATES = LifecycleEvent.LIFECYCLE_STATES;
const PUB = LifecycleEvent.PUBLICATION_STATES;

class SupportLifecycleAdapter extends LifecycleAdapter {
  /**
   * @param {string} entityType   'feedback' | 'contact' | 'faq_question'
   * @param {object} repository   repository của module
   * @param {string} noun         danh từ dùng trong thông báo cho người dùng
   */
  constructor(entityType, repository, noun) {
    super(entityType, {
      strategy: TEMPLATES.SIMPLE,
      // Không liệt kê PURGED: module này không đi tới đó.
      supportedStates: [STATES.ACTIVE, STATES.DELETE_APPROVED, STATES.TRASH]
    });
    this.repository = repository;
    this.noun = noun;
  }

  async load(id) {
    return this.repository.findByIdIncludingDeleted(id);
  }

  /**
   * Trục "xuất bản" của một phiếu hỗ trợ là QUY TRÌNH XỬ LÝ của nó.
   *
   * Phiếu không có khái niệm draft/published, nên ánh xạ về hai giá trị mang
   * đúng ý nghĩa cho nhật ký: phiếu còn mở = 'published' (đang hiển thị với chủ
   * phiếu và khu quản trị), phiếu đã rút = 'hidden'. Cột `status` thật KHÔNG bị
   * đụng tới - nó vẫn là nguồn sự thật duy nhất của quy trình xử lý.
   */
  // eslint-disable-next-line class-methods-use-this
  readStates(entity) {
    if (!entity) return { publicationState: null, lifecycleState: null };
    return {
      publicationState: entity.withdrawn_at ? PUB.HIDDEN : PUB.PUBLISHED,
      lifecycleState: entity.lifecycle_state || STATES.ACTIVE
    };
  }

  /**
   * Ghi trạng thái vòng đời.
   *
   * KHÔNG đụng tới `status`, `withdrawn_at`, phần trả lời hay support_events -
   * xoá một phiếu không được phép viết lại lịch sử của nó.
   */
  async applyState(entity, patch, context, options = {}) {
    const target = patch.lifecycle_state;
    const update = { lifecycle_state: target };

    if (target === STATES.TRASH) {
      await this.repository.saveLifecycleState(entity, update, options);
      await this.repository.softDelete(entity.id, options);
      return entity;
    }

    if (target === STATES.ACTIVE) {
      if (entity.deleted_at) await this.repository.restoreRow(entity.id, options);
      update.purge_after = null;
      await this.repository.saveLifecycleState(entity, update, options);
      return entity;
    }

    await this.repository.saveLifecycleState(entity, update, options);
    return entity;
  }

  // ------------------------------------------------------------------
  // Quy tắc nghiệp vụ
  // ------------------------------------------------------------------

  async beforeDelete(entity, context) {
    if (!entity) return LifecycleDecision.deny(`${this.noun} not found.`, 'not_found');

    // Ghi lại bối cảnh phiếu vào nhật ký - Epic 2 sẽ đọc chính những con số này.
    context.metadata = {
      ...(context.metadata || {}),
      ticketNumber: entity.ticket_number,
      status: entity.status,
      withdrawn: !!entity.withdrawn_at
    };
    return LifecycleDecision.allow();
  }

  async beforeRestore(entity) {
    if (!entity) return LifecycleDecision.deny(`${this.noun} not found.`, 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH) {
      return LifecycleDecision.deny(`This ${this.noun.toLowerCase()} is not in the Trash.`, 'not_in_trash');
    }
    return LifecycleDecision.allow();
  }

  /**
   * TỪ CHỐI TUYỆT ĐỐI - không có nhánh nào trả về allow().
   *
   * Đây không phải một mặc định thận trọng có thể nới ra sau: xem chú thích đầu
   * tệp. Nếu một ngày nghiệp vụ thật sự cần dọn phiếu cũ, thứ phải đổi là chính
   * hai bất biến kia (mã phiếu và lịch sử), không phải dòng này.
   */
  // eslint-disable-next-line class-methods-use-this
  async beforePurge() {
    return LifecycleDecision.deny(
      'Support tickets are never deleted permanently. They keep their ticket '
      + 'number and history so past conversations can always be traced.',
      'support_never_purged'
    );
  }
}

module.exports = { SupportLifecycleAdapter };
