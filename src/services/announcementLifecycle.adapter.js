'use strict';

const { LifecycleAdapter, LifecycleDecision } = require('./lifecycleAdapter');
const { TEMPLATES } = require('./deleteStrategy');
const { LifecyclePermission } = require('./lifecycleContext');
const announcementRepository = require('../repositories/announcement.repository');
const { LifecycleEvent, Announcement } = require('../models');

/**
 * ANNOUNCEMENT LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.5).
 *
 * CHIẾN LƯỢC: TEMPLATES.SIMPLE, dùng nguyên bản.
 *
 * Vì sao SIMPLE là đủ: quy trình duyệt phong phú của Announcement
 * (pending -> approved -> published, hoặc rejected) là trục XUẤT BẢN, không
 * phải trục vòng đời. Bản thân thao tác XOÁ hiện không có bước duyệt, không có
 * đếm ngược và không có điều kiện trạng thái nào - admin xoá được một thông báo
 * ở bất kỳ trạng thái nào. Một chiến lược riêng sẽ là bịa thêm hành vi chưa
 * từng tồn tại, nên không tạo.
 *
 * ============================================================
 * DỊCH TRỤC XUẤT BẢN
 * ============================================================
 * `status` giữ nguyên năm giá trị và vẫn là nguồn sự thật duy nhất. Adapter chỉ
 * DỊCH nó sang từ vựng chung để ghi vào sự kiện:
 *
 *   pending   -> pending_review
 *   approved  -> approved
 *   published -> published
 *   rejected  -> rejected
 *   archived  -> hidden
 *
 * 'archived' ánh xạ sang `hidden` chứ KHÔNG sang trạng thái vòng đời 'archived'.
 * Lý do nằm ở chính nghĩa của nó trong module này: archive() "rút khỏi hộp thư
 * mọi người nhưng giữ lại lịch sử" - đó là một mức HIỂN THỊ, không phải một
 * chặng trên đường xoá. (Ma trận ở Sprint A từng dự tính chuyển nó sang trục
 * vòng đời; bằng chứng trong mã cho thấy điều ngược lại, và Phần 3.4 đã lập
 * tiền lệ: xét từng module theo ngữ nghĩa thật, không chép kết luận.)
 *
 * Nhờ vậy archive() giữ nguyên đường đi cũ và KHÔNG sinh ra một đường lưu trữ
 * thứ hai đi qua engine - đúng thứ đã được ghi nhận là nợ kỹ thuật ở FAQ.
 */

const PUB = LifecycleEvent.PUBLICATION_STATES;
const STATES = LifecycleEvent.LIFECYCLE_STATES;

const STATUS_TO_PUBLICATION = {
  pending: PUB.PENDING_REVIEW,
  approved: PUB.APPROVED,
  published: PUB.PUBLISHED,
  rejected: PUB.REJECTED,
  archived: PUB.HIDDEN
};

class AnnouncementLifecycleAdapter extends LifecycleAdapter {
  constructor() {
    super('announcement', {
      strategy: TEMPLATES.SIMPLE,
      supportedStates: [
        STATES.ACTIVE, STATES.DELETE_APPROVED, STATES.TRASH, STATES.PURGED
      ]
    });
  }

  async load(id) {
    return announcementRepository.findByIdIncludingDeleted(id);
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
   * Quyền của module này: CHỈ QUẢN TRỊ VIÊN - đúng như assertIsAdmin đang canh
   * mọi lối ghi của Announcement. Ở đây chỉ ĐÓNG GÓI kết quả đã có, không thêm
   * một luật quyền nào mới; engine vẫn không bao giờ tự suy ra vai trò
   * (Sprint A Quyết định 9).
   */
  // eslint-disable-next-line class-methods-use-this
  permissionFor(access) {
    const admin = !!(access && access.isAdmin);
    return new LifecyclePermission({
      actorId: (access && access.userId) || null,
      actorRole: admin
        ? LifecycleEvent.ACTOR_ROLES.ADMIN
        : (access && access.isAuthenticated ? LifecycleEvent.ACTOR_ROLES.OWNER : null),
      allowed: admin,
      // Giữ NGUYÊN câu chữ của assertIsAdmin để người dùng không thấy khác đi.
      reason: admin ? null : 'Administrator access is required.'
    });
  }

  async applyState(entity, patch, context, options = {}) {
    const target = patch.lifecycle_state;
    const update = { lifecycle_state: target };

    if (target === STATES.TRASH) {
      await announcementRepository.saveLifecycleState(entity, update, options);
      // KHÔNG đụng announcement_recipients - xem chú thích ở repository.softDelete.
      await announcementRepository.softDelete(entity.id, options);
      return entity;
    }

    if (target === STATES.ACTIVE) {
      if (entity.deleted_at) await announcementRepository.restoreRow(entity.id, options);
      update.purge_after = null;
      /**
       * Khôi phục KHÔNG phát lại thông báo. `status` không bị đụng tới, nên một
       * thông báo đã published quay lại đúng là published và xuất hiện lại
       * trong hộp thư cũ với nguyên trạng thái đã đọc / chưa đọc - chứ không
       * gửi thêm một lượt email hay tạo thêm người nhận nào.
       */
      await announcementRepository.saveLifecycleState(entity, update, options);
      return entity;
    }

    if (target === STATES.PURGED) {
      // announcement_recipients có FK ON DELETE CASCADE nên MySQL tự dọn.
      await announcementRepository.hardDelete(entity.id, options);
      return entity;
    }

    await announcementRepository.saveLifecycleState(entity, update, options);
    return entity;
  }

  // ------------------------------------------------------------------
  // Quy tắc nghiệp vụ
  //
  //     KHÔNG có điều kiện trạng thái nào ở beforeDelete, và đó là CHỦ Ý:
  //     announcementService.delete() hiện không kiểm tra trạng thái, nên thêm
  //     một luật ở đây (ví dụ "không xoá bản đã phát hành") sẽ là bịa ra hành
  //     vi mới, đúng thứ Sprint 3.5 cấm. Nếu sau này nghiệp vụ cần, chỗ để
  //     thêm chính là hàm này.
  // ------------------------------------------------------------------

  async beforeDelete(entity, context) {
    if (!entity) return LifecycleDecision.deny('Announcement not found.', 'not_found');

    // Ghi bối cảnh vào nhật ký: đã phát tới bao nhiêu người, ở trạng thái nào.
    const recipients = await announcementRepository.countRecipients(entity.id);
    context.metadata = {
      ...(context.metadata || {}),
      status: entity.status,
      channel: entity.channel,
      isAutomatic: !!entity.is_automatic,
      publishedAt: entity.published_at,
      expiresAt: entity.expires_at,
      recipients
    };
    return LifecycleDecision.allow();
  }

  async beforeRestore(entity) {
    if (!entity) return LifecycleDecision.deny('Announcement not found.', 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH) {
      return LifecycleDecision.deny('This announcement is not in the Trash.', 'not_in_trash');
    }
    return LifecycleDecision.allow();
  }

  /**
   * Xoá vĩnh viễn chỉ từ Thùng rác, và nó KÉO THEO người nhận.
   *
   * Bản đồ của engine cũng chỉ mở lối trash -> purged; đây là lớp thứ hai cho
   * một thao tác không hoàn tác được.
   */
  async beforePurge(entity, context) {
    if (!entity) return LifecycleDecision.deny('Announcement not found.', 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH) {
      return LifecycleDecision.deny(
        'Move this announcement to the Trash before deleting it permanently.',
        'not_in_trash'
      );
    }

    // Ghi lại thứ SẮP mất: sau khi purge chạy xong không còn cách nào biết
    // thông báo này từng được phát tới bao nhiêu người.
    const recipients = await announcementRepository.countRecipients(entity.id);
    context.metadata = { ...(context.metadata || {}), willDelete: { recipients } };
    return LifecycleDecision.allow();
  }
}

module.exports = new AnnouncementLifecycleAdapter();
module.exports.STATUS_TO_PUBLICATION = STATUS_TO_PUBLICATION;
module.exports.ANNOUNCEMENT_STATUSES = Object.values(Announcement.STATUS);
