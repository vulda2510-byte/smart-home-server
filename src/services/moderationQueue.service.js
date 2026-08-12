'use strict';
const moderationRepository = require('../repositories/moderation.repository');
const registry = require('./moderationRegistry');
const hydrator = require('./moderationHydrator');
const { LifecycleEvent } = require('../models');
const { buildQueueDto } = require('../dtos/moderation');

/**
 * BỘ DỰNG HÀNG ĐỢI (Epic 1, Sprint C Phần 2, Nhiệm vụ 4).
 *
 * CHỈ dựng hàng đợi cho dữ liệu ĐANG CÓ THẬT trong lifecycle_events hôm nay.
 *
 * Sprint C Phần 1 đã kiểm kê. 'delete_approved' CÓ được đi qua, nhưng chỉ như
 * một chặng bên trong MỘT thao tác xoá (active -> delete_approved -> trash):
 * nó không bao giờ là trạng thái ĐANG DỪNG của một mục, nên hàng đợi lọc theo
 * is_current sẽ luôn rỗng. 'delete_requested' thì chưa module nào ghé qua - nó
 * chờ quy trình phê duyệt của Sprint sau. Còn 'Pending Review' nằm ở cột status
 * của từng module chứ không nằm trên trục vòng đời.
 *
 * Dựng hàng đợi cho những thứ đó bây giờ chỉ tạo ra trang trắng vĩnh viễn, nên
 * chúng thuộc về Sprint sau - xem phần Remaining Work của báo cáo.
 *
 * Hàng đợi được khai báo thành BẢNG DỮ LIỆU. Thêm hàng đợi = thêm một phần tử;
 * không có nhánh if nào theo tên module ở tầng này.
 *
 * SPRINT C PHẦN 2.5: mọi hàng đợi trả về ĐÚNG MỘT khuôn (Queue DTO). Trước đó
 * 'module_distribution' cũng nằm trong bảng này, nhưng nó không có `items` và
 * cũng không phân trang được - giữ nó lại thì "mọi hàng đợi cùng khuôn" là câu
 * nói không đúng. Dữ liệu đó CHUYỂN sang Module DTO của '/modules', không mất đi.
 */

const KINDS = Object.freeze({
  STATE: 'state',
  EVENTS: 'events'
});

const QUEUES = Object.freeze({
  /**
   * Thùng rác - hàng đợi lớn nhất và là hàng đợi DUY NHẤT hôm nay phủ cả 11
   * module. Nguồn: cờ is_current + lifecycle_state_after = 'trash'.
   */
  trash: Object.freeze({
    key: 'trash',
    label: 'Trash',
    kind: KINDS.STATE,
    states: Object.freeze([LifecycleEvent.LIFECYCLE_STATES.TRASH])
  }),

  /**
   * Lưu trữ. Hôm nay chỉ FAQ và Membership Plan thực sự vào trạng thái này;
   * hàng đợi vẫn dựng chung một đường, không có ngoại lệ theo module.
   */
  archived: Object.freeze({
    key: 'archived',
    label: 'Archived',
    kind: KINDS.STATE,
    states: Object.freeze([LifecycleEvent.LIFECYCLE_STATES.ARCHIVED])
  }),

  /** Sự kiện vòng đời gần nhất - MỌI nhóm, kể cả thất bại và từ chối quyền. */
  recent_lifecycle: Object.freeze({
    key: 'recent_lifecycle',
    label: 'Recent Lifecycle',
    kind: KINDS.EVENTS,
    categories: null,
    states: null
  }),

  /**
   * Hoạt động gần đây - CHỈ nhóm 'transition'.
   *
   * Khác recent_lifecycle ở đúng một điểm và điểm đó quan trọng: một lần từ chối
   * quyền hay một lần lỗi KHÔNG làm đổi trạng thái, nên nó không phải "hoạt động
   * đã diễn ra". Trộn hai loại vào một dòng thời gian sẽ khiến người đọc tưởng
   * thao tác đã thành công.
   */
  recent_activity: Object.freeze({
    key: 'recent_activity',
    label: 'Recent Activity',
    kind: KINDS.EVENTS,
    categories: Object.freeze([LifecycleEvent.CATEGORIES.TRANSITION]),
    states: null
  })
});

const QUEUE_KEYS = Object.freeze(Object.keys(QUEUES));

// Hàng đợi đã bị gỡ khỏi bảng trên, kèm chỗ dữ liệu chuyển tới. Có mặt để lời
// từ chối nói được người gọi phải đi đâu, thay vì chỉ bảo "không tồn tại".
const RELOCATED = Object.freeze({
  module_distribution: 'GET /api/v1/admin/moderation/modules'
});

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

/**
 * Hai cách dựng, tra bằng bảng chứ không bằng switch.
 * Cả hai trả về { rows, total } thô; Queue DTO do build() dựng, một chỗ duy nhất.
 */
const BUILDERS = {
  async [KINDS.STATE](definition, filter, scope) {
    /**
     * Bộ lọc trạng thái của người dùng CẮT VÀO trạng thái của hàng đợi, không
     * thay thế nó. `?lifecycleState=archived` trên hàng đợi Trash phải cho ra
     * rỗng - Trash theo định nghĩa không chứa mục nào đang lưu trữ - chứ không
     * được lặng lẽ biến nó thành hàng đợi Archived.
     */
    const states = filter.lifecycleStates.length
      ? definition.states.filter(s => filter.lifecycleStates.includes(s))
      : definition.states;

    if (!states.length) return { rows: [], total: 0 };

    const { count, rows } = await moderationRepository.findCurrentByStates(states, {
      entityTypes: scope,
      actorId: filter.actor,
      from: filter.dateRange.from,
      to: filter.dateRange.to,
      page: filter.page,
      limit: filter.limit,
      sort: filter.sort
    });

    return { rows, total: count };
  },

  async [KINDS.EVENTS](definition, filter, scope) {
    // Hàng đợi khoá cứng nhóm sự kiện của nó (recent_activity chỉ 'transition');
    // bộ lọc của người dùng chỉ được thu hẹp thêm, không được mở rộng.
    const categories = definition.categories
      ? (filter.eventCategories.length
        ? definition.categories.filter(c => filter.eventCategories.includes(c))
        : definition.categories)
      : (filter.eventCategories.length ? filter.eventCategories : null);

    if (definition.categories && categories && !categories.length) {
      return { rows: [], total: 0 };
    }

    const { count, rows } = await moderationRepository.findRecentEvents({
      entityTypes: scope,
      categories,
      eventTypes: filter.eventTypes.length ? filter.eventTypes : null,
      lifecycleStates: filter.lifecycleStates.length ? filter.lifecycleStates : null,
      actorId: filter.actor,
      from: filter.dateRange.from,
      to: filter.dateRange.to,
      page: filter.page,
      limit: filter.limit,
      sort: filter.sort
    });

    return { rows, total: count };
  }
};

class ModerationQueueService {
  get QUEUES() {
    return QUEUES;
  }

  get QUEUE_KEYS() {
    return QUEUE_KEYS;
  }

  /** Mô tả hàng đợi cho tầng trên - định nghĩa, không phải dữ liệu. */
  describe() {
    return QUEUE_KEYS.map(key => ({
      key,
      label: QUEUES[key].label,
      kind: QUEUES[key].kind,
      states: QUEUES[key].states ? QUEUES[key].states.slice() : null
    }));
  }

  /**
   * Dựng MỘT hàng đợi -> Queue DTO.
   *
   * `scope` là danh sách entity_type mà người xem được phép nhìn, do
   * moderation.service tính từ quyền và truyền xuống. Tầng này không tự suy ra
   * quyền của ai cả.
   */
  async build(queueKey, filter, scope = null, access = null) {
    const definition = QUEUES[queueKey];
    if (!definition) {
      if (RELOCATED[queueKey]) {
        throw badRequest(
          `'${queueKey}' is no longer a queue. Use ${RELOCATED[queueKey]} instead.`
        );
      }
      throw badRequest(
        `Unknown moderation queue '${queueKey}'. Available: ${QUEUE_KEYS.join(', ')}.`
      );
    }

    const allowed = registry.resolveScope(scope);
    // Lọc theo module do người dùng chọn, nhưng luôn CẮT vào phạm vi quyền:
    // một entity_type gõ tay trong query string không được mở thêm gì.
    const requested = filter.entityTypes.length
      ? allowed.filter(t => filter.entityTypes.includes(t))
      : allowed;

    const { rows, total } = await BUILDERS[definition.kind](definition, filter, requested);

    return buildQueueDto({
      key: definition.key,
      label: definition.label,
      kind: definition.kind,
      states: definition.states,
      items: await hydrator.hydrateEvents(rows, access),
      total,
      filter,
      scope: requested
    });
  }
}

module.exports = new ModerationQueueService();
module.exports.KINDS = KINDS;
