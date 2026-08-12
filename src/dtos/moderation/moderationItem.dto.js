'use strict';
const { CONTRACT_VERSION, freezeDeep, toIso } = require('./contract');
const { buildPermissions, DENY_ALL } = require('./permission.dto');

/**
 * MODERATION ITEM (Epic 1, Sprint C Phần 2.5, Nhiệm vụ 1).
 *
 * MỘT khuôn duy nhất cho mọi thực thể có vòng đời, bất kể nó đến từ Recipe,
 * Contest, Tip, Announcement, Membership, FAQ hay Support.
 *
 * Giao diện KHÔNG BAO GIỜ được biết dòng này vốn là bảng nào. Đó không phải sở
 * thích kiến trúc: Trash Center hiển thị 11 module trong CÙNG một danh sách, nên
 * nếu mỗi module trả một khuôn riêng thì màn hình đó sẽ phải chứa 11 nhánh dựng
 * hàng - và mỗi module mới sau này thêm nhánh thứ 12.
 *
 * HAI PHẦN, ĐỪNG TRỘN:
 *   - phần SỰ KIỆN (`event`, `eventCategory`, `lifecycleState`, `actor`) đến từ
 *     lifecycle_events và luôn có, kể cả khi thực thể đã bị xoá vĩnh viễn;
 *   - phần THỰC THỂ (`title`, `subtitle`, `owner`, `createdAt`...) đến từ bảng
 *     của module và có thể KHÔNG có.
 *
 * `missing = true` chính là trường hợp thứ hai. Hai nguyên nhân đều hợp lệ: mục
 * đã purge (Sprint A Quyết định 11 - xoá thật, chỉ còn nhật ký), hoặc mục bị xoá
 * bằng đường không đi qua engine. Trường hợp sau là mục mồ côi, và đó đúng là
 * thứ Moderation Center cần cho thấy chứ không phải giấu đi.
 */

/** Khối module - giao diện dựng nhãn từ đây, không tự dịch entity_type. */
function buildModuleRef(entry, entityType) {
  return {
    key: entityType,
    label: entry ? entry.label : entityType,
    plural: entry ? entry.plural : entityType,
    apiBase: entry ? entry.apiBase : null
  };
}

/**
 * Người thao tác.
 *
 * `username` và `displayName` để `null` có chủ ý: lifecycle_events cố ý KHÔNG có
 * khoá ngoại sang users (purge một tài khoản không được xoá trắng nhật ký kiểm
 * toán), nên muốn có tên thì phải thêm một lượt tra bảng users. Sprint 2.5 chỉ
 * đóng băng hợp đồng, không thêm truy vấn - nhưng trường được chốt ngay từ bây
 * giờ để lần bổ sung sau không làm đổi hình dạng phản hồi.
 */
function buildActor(event) {
  return {
    id: event.actor_id || null,
    role: event.actor_role || null,
    source: event.source || null,
    username: null,
    displayName: null
  };
}

/** Chủ sở hữu của thực thể. Cùng lý do như trên với hai trường tên. */
function buildOwner(ownerId) {
  return {
    id: ownerId || null,
    username: null,
    displayName: null
  };
}

/**
 * @param {object}      event   dòng lifecycle_events (bản ghi hoặc plain)
 * @param {object|null} entity  kết quả hydrate của module, null nếu không tra được
 * @param {object|null} entry   mục trong moderationRegistry
 * @param {object|null} access  người xem
 * @param {object}      labels  bảng nhãn sự kiện đã đóng băng của Sprint B
 */
function buildModerationItem(event, entity, entry, access, labels = {}) {
  const eventType = event.event_type;

  return freezeDeep({
    contractVersion: CONTRACT_VERSION,

    // Danh tính THỰC THỂ, không phải danh tính sự kiện. Sự kiện nằm trong `event`.
    id: event.entity_id,
    entityType: event.entity_type,
    module: buildModuleRef(entry, event.entity_type),

    title: entity ? entity.title : null,
    subtitle: entity ? entity.subtitle : null,
    owner: buildOwner(entity ? entity.ownerId : null),

    lifecycleState: event.lifecycle_state_after || null,
    publicationState: event.publication_state_after || (entity ? entity.status : null) || null,

    event: {
      id: event.id,
      seq: event.seq != null ? Number(event.seq) : null,
      type: eventType,
      label: labels[eventType] || eventType,
      occurredAt: toIso(event.created_at),
      version: event.event_version != null ? Number(event.event_version) : null
    },
    eventCategory: event.event_category || null,

    // Mốc thời gian của THỰC THỂ. Null khi mục không còn tra được - không lấy
    // tạm mốc của sự kiện thay vào, vì hai thứ đó trả lời hai câu hỏi khác nhau.
    createdAt: entity ? toIso(entity.createdAt) : null,
    updatedAt: entity ? toIso(entity.updatedAt) : null,
    deletedAt: entity ? toIso(entity.deletedAt) : null,

    actor: buildActor(event),
    permissions: entry ? buildPermissions(entry.capabilities, access) : DENY_ALL,

    missing: entity === null,

    metadata: {
      isCurrent: !!event.is_current,
      lifecycleStateBefore: event.lifecycle_state_before || null,
      publicationStateBefore: event.publication_state_before || null,
      // Trạng thái GHI TRÊN HÀNG của module. Đối chiếu với `lifecycleState` ở
      // trên (đến từ nhật ký) là cách phát hiện lệch giữa hai nguồn.
      lifecycleStateOnRow: entity ? entity.lifecycleStateOnRow : null,
      reason: event.reason || null,
      batchId: event.batch_id || null,
      correlationId: event.correlation_id || null
    }
  });
}

module.exports = { buildModerationItem };
