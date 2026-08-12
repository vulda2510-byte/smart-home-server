'use strict';
const { CONTRACT_VERSION, freezeDeep, toIso } = require('./contract');

/**
 * HỢP ĐỒNG TIMELINE (Epic 1, Sprint C Phần 2.5, Nhiệm vụ 4).
 *
 * MỘT khuôn cho lịch sử vòng đời của mọi module. Timeline của một công thức,
 * một cuộc thi, một phiếu góp ý hay một gói thành viên đều đọc ra như nhau.
 *
 * Sprint C Phần 2 (Nhiệm vụ 6) đã hợp nhất ĐƯỜNG DẪN: '/:id/lifecycle' là tên
 * chính thức, '/:id/timeline' là bí danh cũ. Sprint 2.5 hợp nhất nốt HÌNH DẠNG
 * phản hồi - hai việc khác nhau, và việc thứ hai mới là thứ giao diện đọc.
 *
 * `entity` có thể null: mục đã purge vẫn còn nguyên nhật ký nhưng không còn hàng
 * thật (Sprint A Quyết định 11). Timeline vẫn phải xem được - đó thường là lúc
 * người ta cần nó nhất.
 */

/** Một mốc trên dòng thời gian. */
function buildTimelineEntry(event, labels = {}) {
  const eventType = event.event_type;

  return {
    id: event.id,
    seq: event.seq != null ? Number(event.seq) : null,

    event: eventType,
    eventLabel: labels[eventType] || eventType,
    category: event.event_category || null,

    actor: {
      id: event.actor_id || null,
      role: event.actor_role || null,
      source: event.source || null,
      username: null,
      displayName: null
    },

    timestamp: toIso(event.created_at),

    lifecycleState: event.lifecycle_state_after || null,
    lifecycleStateBefore: event.lifecycle_state_before || null,
    publicationState: event.publication_state_after || null,
    publicationStateBefore: event.publication_state_before || null,

    metadata: {
      reason: event.reason || null,
      batchId: event.batch_id || null,
      correlationId: event.correlation_id || null,
      isCurrent: !!event.is_current,
      eventVersion: event.event_version != null ? Number(event.event_version) : null
    }
  };
}

/**
 * @param {object}      params.entry   mục moderationRegistry (có thể null)
 * @param {Array}       params.events  dòng lifecycle_events, ĐÃ sắp cũ -> mới
 * @param {object|null} params.entity  kết quả hydrate của module
 */
function buildTimelineDto({ entityType, entityId, entry, entity, events, labels = {} }) {
  const rows = events.map(event => buildTimelineEntry(event, labels));

  return freezeDeep({
    contractVersion: CONTRACT_VERSION,

    entityType,
    entityId,
    module: {
      key: entityType,
      label: entry ? entry.label : entityType,
      plural: entry ? entry.plural : entityType,
      apiBase: entry ? entry.apiBase : null
    },

    entity: entity ? {
      id: entity.id,
      title: entity.title,
      subtitle: entity.subtitle,
      owner: { id: entity.ownerId || null, username: null, displayName: null },
      status: entity.status || null,
      lifecycleStateOnRow: entity.lifecycleStateOnRow || null,
      createdAt: toIso(entity.createdAt),
      updatedAt: toIso(entity.updatedAt),
      deletedAt: toIso(entity.deletedAt)
    } : null,

    missing: entity === null,

    count: rows.length,
    /**
     * Trạng thái vòng đời ĐANG có hiệu lực. Đưa sẵn ra đây để giao diện không
     * phải tự đọc mảng rồi tự suy - hai nơi cùng suy một điều là hai nơi có thể
     * suy khác nhau.
     *
     * CHỈ tính mốc thuộc nhóm 'transition'. Lấy đại mốc CUỐI là sai, và sai một
     * cách nguy hiểm: một lần chuyển trạng thái bị từ chối vẫn ghi lại sự kiện
     * 'transition_denied' với `lifecycle_state_after` là trạng thái ĐÃ ĐỊNH
     * TỚI. Một mục đang 'active' bị từ chối purge sẽ có mốc cuối mang giá trị
     * 'purged', và màn hình sẽ khai báo mục đó đã bị xoá vĩnh viễn trong khi nó
     * vẫn nằm nguyên đó.
     *
     * Cùng quy tắc mà Sprint B đã đặt trong model: chỉ 'transition' mới được
     * mang cờ is_current (xem LifecycleEvent.isCurrentBearing).
     */
    currentState: (() => {
      for (let i = rows.length - 1; i >= 0; i--) {
        if (rows[i].category === 'transition') return rows[i].lifecycleState;
      }
      return null;
    })(),
    entries: rows
  });
}

module.exports = { buildTimelineDto, buildTimelineEntry };
