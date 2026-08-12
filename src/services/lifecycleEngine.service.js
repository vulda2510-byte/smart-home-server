'use strict';

const crypto = require('crypto');
const lifecycleEventRepository = require('../repositories/lifecycleEvent.repository');
const { LifecycleContext, LifecyclePermission } = require('./lifecycleContext');
const { LifecycleAdapter, LifecycleDecision } = require('./lifecycleAdapter');
const logger = require('../config/logger');
const { sequelize, LifecycleEvent } = require('../models');

/**
 * ==================================================================
 * LIFECYCLE ENGINE (Epic 1, Sprint B Phần 2)
 * ==================================================================
 *
 * Bộ máy chuyển trạng thái DÙNG CHUNG cho mọi module. Nó biết đúng ba việc:
 *
 *   1. Chuyển trạng thái này có hợp lệ trên bản đồ không   -> validateTransition
 *   2. Ghi trạng thái mới và một dòng sự kiện, cùng giao dịch -> transition
 *   3. Dời con trỏ "dòng nào đang hiện hành"               -> updateCurrentEvent
 *
 * NÓ KHÔNG BIẾT:
 *   - Module nào. Không require một service module nào, và sẽ không bao giờ.
 *     Bảng nào, cột nào là chuyện của adapter.
 *   - Quy tắc nghiệp vụ. "Cuộc thi đang diễn ra" là câu hỏi của adapter
 *     (Sprint A Quyết định 3).
 *   - Quyền. Nó ĐỌC kết quả `permission.allowed` đã được quyết ở tầng trên, và
 *     không bao giờ nhìn vai trò để tự kết luận (Sprint A Quyết định 9).
 *
 * PHẦN 2 KHÔNG NỐI MODULE NÀO. Engine chạy được với adapter = null ("chỉ ghi sự
 * kiện"), và đó chính là cách nó được kiểm chứng trước khi có module thật.
 *
 * VÌ SAO SỰ KIỆN THẤT BẠI ĐI Ở GIAO DỊCH RIÊNG:
 * một lần xoá bị adapter phủ quyết phải ĐỂ LẠI DẤU VẾT, nhưng bản thân thao tác
 * thì phải quay lui. Nếu ghi chung một giao dịch, dấu vết sẽ quay lui cùng - và
 * Epic 6 sẽ không bao giờ đếm được số lần bị chặn. Đây là chỗ DUY NHẤT trong
 * thiết kế cố ý dùng hai giao dịch.
 */

function httpError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const STATES = LifecycleEvent.LIFECYCLE_STATES;
const EVENTS = LifecycleEvent.EVENTS;

class LifecycleEngineService {
  get STATES() { return STATES; }
  get EVENTS() { return EVENTS; }
  get PUBLICATION_STATES() { return LifecycleEvent.PUBLICATION_STATES; }

  newId() {
    return `lce-${crypto.randomUUID()}`;
  }

  // ==================================================================
  // 1. THẨM ĐỊNH CHUYỂN TRẠNG THÁI
  // ==================================================================

  /**
   * Chuyển từ trạng thái này sang trạng thái kia có hợp lệ không.
   *
   * Đọc thẳng bản đồ LIFECYCLE_TRANSITIONS trên model - engine không giữ bản sao
   * thứ hai của luật đi, vì hai bản sao sẽ lệch nhau.
   *
   * `from` bằng null nghĩa là thực thể chưa từng có sự kiện nào (module vừa được
   * nối vào nền tảng). Khi đó coi như đang ở 'active' - đó là trạng thái mặc
   * định của mọi hàng đang sống.
   */
  validateTransition(from, to) {
    const source = from || STATES.ACTIVE;

    if (!LifecycleEvent.LIFECYCLE_STATE_VALUES.includes(to)) {
      return LifecycleDecision.deny(`Unknown lifecycle state: ${to}`, 'unknown_state');
    }
    if (!LifecycleEvent.LIFECYCLE_STATE_VALUES.includes(source)) {
      return LifecycleDecision.deny(`Unknown lifecycle state: ${source}`, 'unknown_state');
    }
    if (source === to) {
      return LifecycleDecision.deny('This item is already in that state.', 'no_op');
    }

    const allowed = LifecycleEvent.LIFECYCLE_TRANSITIONS[source] || [];
    if (!allowed.includes(to)) {
      return LifecycleDecision.deny(
        `Cannot move from ${source} to ${to}.`,
        'invalid_transition'
      );
    }
    return LifecycleDecision.allow();
  }

  /** Chiến lược của ngữ cảnh có cho phép chặng đang xét không. */
  validateStrategy(context, targetState) {
    const strategy = context.strategy;

    // Bảng tra: trạng thái đích -> cờ chiến lược phải bật. Khai báo thành dữ
    // liệu để thêm một chặng mới không phải sửa một chuỗi if/else.
    const REQUIRED = {
      [STATES.TRASH]: 'allowTrash',
      [STATES.PURGED]: 'allowPurge',
      [STATES.ACTIVE]: 'allowRestore'
    };

    const flag = REQUIRED[targetState];
    if (flag && !strategy.allows(flag)) {
      return LifecycleDecision.deny(
        `This item does not support that action.`,
        `strategy_${flag}`
      );
    }

    // `requireApproval` CỐ Ý không được kiểm ở đây. Nó nói AI được phép duyệt,
    // mà quyền thì đã quyết ở tầng trên (Sprint A Quyết định 9) - engine đọc kết
    // quả chứ không tự kết luận. Bản đồ chuyển trạng thái đã lo phần lối đi.

    if (strategy.requireReason
      && (targetState === STATES.DELETE_REQUESTED || targetState === STATES.TRASH)
      && !context.reason) {
      return LifecycleDecision.deny('A reason is required for this action.', 'reason_required');
    }

    return LifecycleDecision.allow();
  }

  // ==================================================================
  // 2. GHI SỰ KIỆN
  // ==================================================================

  /**
   * Thêm MỘT dòng sự kiện.
   *
   * Đây là lối ghi DUY NHẤT vào lifecycle_events. Mọi thứ khác trong nền tảng -
   * kể cả transition() - đều đi qua đây, nên "một sự kiện, một dòng" là thứ có
   * thể bảo đảm chứ không phải hy vọng.
   */
  async emitEvent({
    entityType,
    entityId,
    event,
    context,
    fromPublicationState = null,
    toPublicationState = null,
    fromLifecycleState = null,
    toLifecycleState = null,
    reason = null,
    metadata = null,
    markCurrent = null
  }, options = {}) {
    if (!LifecycleEvent.EVENT_VALUES.includes(event)) {
      // Hợp đồng sự kiện đã đóng băng: một tên lạ nghĩa là ai đó vừa bịa thêm
      // sự kiện riêng của module - đúng thứ Bước 8 cấm.
      throw new Error(`Unknown lifecycle event: ${event}`);
    }

    const category = LifecycleEvent.categoryFor(event);
    // Chỉ sự kiện chuyển trạng thái mới được mang cờ hiện hành. Một lần bị từ
    // chối không làm thực thể đổi trạng thái, nên nếu nó cướp cờ thì mục đó sẽ
    // biến mất khỏi Trash Center.
    const isCurrent = markCurrent === null
      ? LifecycleEvent.isCurrentBearing(event)
      : (markCurrent === true && LifecycleEvent.isCurrentBearing(event));

    if (isCurrent) {
      await this.updateCurrentEvent(entityType, entityId, options);
    }

    return lifecycleEventRepository.append({
      id: this.newId(),
      event_type: event,
      event_category: category,
      event_version: LifecycleEvent.CURRENT_VERSION,
      entity_type: entityType,
      entity_id: entityId,
      publication_state_before: fromPublicationState,
      publication_state_after: toPublicationState,
      lifecycle_state_before: fromLifecycleState,
      lifecycle_state_after: toLifecycleState,
      actor_id: context.permission.actorId,
      actor_role: context.permission.actorRole,
      source: context.source,
      reason: reason || context.reason,
      metadata: metadata || context.metadata,
      batch_id: context.batchId,
      correlation_id: context.correlationId,
      is_current: isCurrent
    }, options);
  }

  /**
   * Hạ cờ hiện hành của dòng cũ.
   *
   * Phải chạy TRƯỚC khi thêm dòng hiện hành mới và trong CÙNG giao dịch: khoá
   * duy nhất uq_lifecycle_events_current (trên cột sinh current_entity_key) chỉ
   * cho phép một dòng mang cờ, nên thứ tự ngược lại sẽ báo trùng khoá.
   */
  async updateCurrentEvent(entityType, entityId, options = {}) {
    return lifecycleEventRepository.clearCurrent(entityType, entityId, options);
  }

  /**
   * Ghi một sự kiện thất bại - LUÔN ở giao dịch riêng.
   *
   * Không bao giờ ném lỗi ra ngoài: nếu ghi được dấu vết thì tốt, nhưng không
   * ghi được cũng không được phép che mất lỗi THẬT mà nó đang mô tả.
   */
  async recordFailure({ entityType, entityId, event, context, reason, code, states = {} }) {
    try {
      await this.emitEvent({
        entityType,
        entityId,
        event,
        context,
        fromLifecycleState: states.fromLifecycleState || null,
        toLifecycleState: states.toLifecycleState || null,
        fromPublicationState: states.fromPublicationState || null,
        toPublicationState: states.toPublicationState || null,
        reason,
        metadata: { ...(context.metadata || {}), code: code || null }
      });
    } catch (error) {
      logger.error(`[lifecycle] could not record ${event}: ${error.message}`);
    }
  }

  // ==================================================================
  // 3. CHUYỂN TRẠNG THÁI
  // ==================================================================

  /**
   * Thực hiện MỘT lần chuyển trạng thái vòng đời.
   *
   * Thứ tự dưới đây là thứ tự đã chốt ở Sprint A phần Adapter Architecture và
   * KHÔNG được đảo: quyền trước, luật đi sau, quy tắc nghiệp vụ sau nữa, ghi
   * sau cùng. Đảo hai bước đầu sẽ làm rò rỉ sự tồn tại của thực thể cho người
   * không có quyền.
   *
   * Chạy được KHÔNG CẦN adapter: khi context.adapter = null, engine chỉ ghi sự
   * kiện và không đụng vào bảng nào. Đó là chế độ Phần 2 dùng để tự kiểm chứng.
   */
  async transition({
    entityType,
    entityId,
    event,
    toLifecycleState = null,
    toPublicationState = null
  }, context) {
    if (!(context instanceof LifecycleContext)) {
      throw new Error('transition() requires a LifecycleContext.');
    }
    if (!entityType || !entityId) {
      throw new Error('transition() requires entityType and entityId.');
    }

    const adapter = context.adapter;
    if (adapter && !(adapter instanceof LifecycleAdapter)) {
      throw new Error('context.adapter must extend LifecycleAdapter.');
    }

    // --- 1. QUYỀN (đã quyết ở tầng trên; engine chỉ đọc kết quả) ------
    if (!context.permission.allowed) {
      await this.recordFailure({
        entityType,
        entityId,
        event: EVENTS.PERMISSION_DENIED,
        context,
        reason: context.permission.reason || 'You do not have permission to do that.',
        code: 'permission_denied'
      });
      throw httpError(
        context.permission.reason || 'You do not have permission to do that.',
        403
      );
    }

    // --- 2. TRẠNG THÁI HIỆN TẠI --------------------------------------
    let entity = null;
    let from = { publicationState: null, lifecycleState: null };

    if (adapter) {
      entity = await adapter.load(entityId);
      if (!entity) throw httpError('Item not found.', 404);
      from = adapter.readStates(entity);
    } else {
      // Không có adapter: lấy trạng thái từ chính dòng hiện hành của nhật ký.
      const current = await lifecycleEventRepository.findCurrent(entityType, entityId);
      if (current) {
        from = {
          publicationState: current.publication_state_after,
          lifecycleState: current.lifecycle_state_after
        };
      }
    }

    // --- 3. LUẬT ĐI + CHIẾN LƯỢC -------------------------------------
    if (toLifecycleState) {
      const legal = this.validateTransition(from.lifecycleState, toLifecycleState);
      if (!legal.allow) {
        await this.recordFailure({
          entityType,
          entityId,
          event: EVENTS.TRANSITION_DENIED,
          context,
          reason: legal.reason,
          code: legal.code,
          states: {
            fromLifecycleState: from.lifecycleState,
            toLifecycleState
          }
        });
        throw httpError(legal.reason, 409);
      }

      const permitted = this.validateStrategy(context, toLifecycleState);
      if (!permitted.allow) {
        await this.recordFailure({
          entityType,
          entityId,
          event: EVENTS.TRANSITION_DENIED,
          context,
          reason: permitted.reason,
          code: permitted.code,
          states: { fromLifecycleState: from.lifecycleState, toLifecycleState }
        });
        throw httpError(permitted.reason, 409);
      }
    }

    // --- 4. QUY TẮC NGHIỆP VỤ (adapter có quyền phủ quyết) ------------
    const hooks = LifecycleAdapter.hooksFor(toLifecycleState);
    if (adapter && hooks.before) {
      const decision = await adapter[hooks.before](entity, context);
      if (!decision || !decision.allow) {
        const reason = (decision && decision.reason) || 'This action is not allowed.';
        await this.recordFailure({
          entityType,
          entityId,
          event: EVENTS.TRANSITION_DENIED,
          context,
          reason,
          code: (decision && decision.code) || 'business_rule',
          states: { fromLifecycleState: from.lifecycleState, toLifecycleState }
        });
        throw httpError(reason, 409);
      }
    }

    // --- 5. GHI: trạng thái + sự kiện, MỘT giao dịch ------------------
    let created = null;
    try {
      created = await sequelize.transaction(async (t) => {
        if (adapter) {
          const patch = {};
          if (toLifecycleState) patch.lifecycle_state = toLifecycleState;
          if (toPublicationState) patch.publication_state = toPublicationState;
          await adapter.applyState(entity, patch, context, { transaction: t });
        }

        const row = await this.emitEvent({
          entityType,
          entityId,
          event,
          context,
          fromPublicationState: from.publicationState,
          toPublicationState: toPublicationState || from.publicationState,
          fromLifecycleState: from.lifecycleState,
          toLifecycleState: toLifecycleState || from.lifecycleState
        }, { transaction: t });

        if (adapter && hooks.after && toLifecycleState !== STATES.PURGED) {
          await adapter[hooks.after](entity, context, { transaction: t });
        }

        return row;
      });
    } catch (error) {
      await this.recordFailure({
        entityType,
        entityId,
        event: this.failureEventFor(toLifecycleState),
        context,
        reason: error.message,
        code: 'transaction_failed',
        states: { fromLifecycleState: from.lifecycleState, toLifecycleState }
      });
      throw error;
    }

    // afterPurge chạy SAU cam kết: tới lúc đó hàng đã không còn tồn tại nữa.
    if (adapter && toLifecycleState === STATES.PURGED) {
      try {
        await adapter.afterPurge(entity, context);
      } catch (error) {
        logger.error(`[lifecycle] afterPurge failed for ${entityType}:${entityId}: ${error.message}`);
      }
    }

    return {
      ok: true,
      entityType,
      entityId,
      event,
      from,
      to: {
        publicationState: toPublicationState || from.publicationState,
        lifecycleState: toLifecycleState || from.lifecycleState
      },
      eventId: created ? created.id : null,
      seq: created ? Number(created.seq) : null
    };
  }

  /** Sự kiện thất bại tương ứng với chặng đang đi. */
  // eslint-disable-next-line class-methods-use-this
  failureEventFor(targetState) {
    if (targetState === STATES.PURGED) return EVENTS.PURGE_FAILED;
    if (targetState === STATES.ACTIVE) return EVENTS.RESTORE_FAILED;
    return EVENTS.DELETE_FAILED;
  }

  // ==================================================================
  // 4. ĐỌC
  // ==================================================================

  /** Timeline của một thực thể - dùng chung cho Profile lẫn khu quản trị. */
  async getTimeline(entityType, entityId, { categories = null } = {}) {
    return lifecycleEventRepository.findTimeline(entityType, entityId, { categories });
  }

  /** Trạng thái vòng đời đang có hiệu lực, theo nhật ký. */
  async getCurrentState(entityType, entityId) {
    const current = await lifecycleEventRepository.findCurrent(entityType, entityId);
    if (!current) return null;
    return {
      lifecycleState: current.lifecycle_state_after,
      publicationState: current.publication_state_after,
      event: current.event_type,
      at: current.created_at,
      actorId: current.actor_id,
      actorRole: current.actor_role
    };
  }

  async getBatch(batchId) {
    return lifecycleEventRepository.findByBatch(batchId);
  }

  async getCorrelation(correlationId) {
    return lifecycleEventRepository.findByCorrelation(correlationId);
  }

  /** Mã gom nhóm cho một thao tác hàng loạt (Sprint A Quyết định 8). */
  newBatchId() {
    return `lcb-${crypto.randomUUID()}`;
  }
}

module.exports = new LifecycleEngineService();
module.exports.LifecycleContext = LifecycleContext;
module.exports.LifecyclePermission = LifecyclePermission;
module.exports.LifecycleAdapter = LifecycleAdapter;
module.exports.LifecycleDecision = LifecycleDecision;
