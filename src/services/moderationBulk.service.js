'use strict';
const registry = require('./moderationRegistry');
const actionRegistry = require('./moderationAction.registry');
const lifecycleEngine = require('./lifecycleEngine.service');
const lifecycleEventRepository = require('../repositories/lifecycleEvent.repository');
const {
  CONTRACT_VERSION,
  freezeDeep,
  buildBulkResultDto,
  buildItemResult,
  buildPermissions,
  BULK_OUTCOMES
} = require('../dtos/moderation');

/**
 * THAO TÁC HÀNG LOẠT (Epic 1, Sprint C Phần 2 dựng khung, Phần 5 cài đặt).
 *
 * SÁU ĐIỀU KHUNG NÀY BẢO ĐẢM:
 *
 *   1. KHÔNG BAO GIỜ đi tắt qua Lifecycle Engine. Mỗi mục đi trọn đường
 *      service của module -> adapter -> engine -> repository -> lifecycle_events.
 *      Ở đây không có một câu UPDATE hay DELETE nào.
 *   2. THÀNH CÔNG MỘT PHẦN là kết quả hợp lệ, không phải sự cố. Một mục bị
 *      adapter từ chối KHÔNG kéo đổ cả lô, và mục đã thành công KHÔNG bị hoàn
 *      tác vì mục sau đó hỏng. Không có giao dịch bao ngoài cả lô.
 *   3. MỖI MỤC CÓ MỘT KẾT QUẢ RIÊNG. Không mục nào bị bỏ qua trong im lặng, và
 *      không mục nào bị báo thành công giả để lô trông đẹp.
 *   4. CẢ LÔ MANG CHUNG MỘT batch_id do lifecycleEngine cấp, còn correlation_id
 *      thì RIÊNG cho từng mục - xem chú thích ở dispatch().
 *   5. TRẠNG THÁI ĐƯỢC ĐỌC LẠI TỪ MÁY CHỦ. Trình duyệt gửi lên id, không gửi
 *      trạng thái; mọi phán quyết dựa trên dữ liệu đọc tại thời điểm thực thi.
 *   6. QUYỀN ĐƯỢC KIỂM TRA HAI LẦN: một lần ở đây theo khai báo của sổ đăng ký,
 *      và một lần nữa bên trong service của module lúc thực thi. Nút bị ẩn ở
 *      giao diện KHÔNG BAO GIỜ là ranh giới bảo mật.
 *
 * Khung này KHÔNG chứa quy tắc nghiệp vụ của module nào. Nó điều phối; adapter
 * quyết định tính hợp lệ nghiệp vụ.
 */

const MAX_ITEMS = 100;

/**
 * Hành động hàng loạt được công bố.
 *
 * `permission` trỏ tới đúng cờ trong Permission DTO, nên "được phép" ở giao diện
 * và "được phép" ở đây luôn đọc từ cùng một nguồn.
 */
const ACTIONS = Object.freeze({
  restore: Object.freeze({
    key: 'restore', label: 'Restore', permission: 'canRestore', danger: false
  }),
  archive: Object.freeze({
    key: 'archive', label: 'Archive', permission: 'canArchive', danger: false
  }),
  purge: Object.freeze({
    key: 'purge', label: 'Purge', permission: 'canPurge', danger: true
  })
});

const ACTION_KEYS = Object.freeze(Object.keys(ACTIONS));

function httpError(status, message, code = null) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

/**
 * Chuẩn hoá đầu vào thành [{ entityType, entityId }].
 * Chấp nhận cả 'recipe:abc' lẫn { entityType, entityId } - nhưng chỉ chuẩn hoá,
 * không phán xét quyền.
 */
function normalizeItems(items) {
  if (!Array.isArray(items) || !items.length) {
    throw httpError(400, 'Bulk request must contain at least one item.', 'BULK_EMPTY');
  }
  if (items.length > MAX_ITEMS) {
    throw httpError(400, `Bulk request is limited to ${MAX_ITEMS} items.`, 'BULK_TOO_LARGE');
  }

  return items.map((raw, index) => {
    if (typeof raw === 'string') {
      const at = raw.indexOf(':');
      if (at <= 0 || at === raw.length - 1) {
        throw httpError(400, `Item ${index} must look like 'entity_type:entity_id'.`);
      }
      return { entityType: raw.slice(0, at), entityId: raw.slice(at + 1) };
    }
    if (raw && raw.entityType && raw.entityId) {
      return { entityType: String(raw.entityType), entityId: String(raw.entityId) };
    }
    throw httpError(400, `Item ${index} must provide entityType and entityId.`);
  });
}

/** Gom theo module. Đây là bước khiến "20 mục" thành "3 nhóm", không phải 20 lần. */
function groupByEntity(items) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.entityType)) groups.set(item.entityType, []);
    groups.get(item.entityType).push(item.entityId);
  }
  return groups;
}

/**
 * Tách mục trùng ra khỏi mục sẽ thực sự chạy.
 *
 * Gửi cùng một mục hai lần KHÔNG phải lỗi của người dùng - danh sách chọn dễ
 * sinh ra điều đó. Nhưng chạy hai lần thì lần thứ hai đâm vào chốt "đã ở trạng
 * thái đó" của engine và hiện ra như một thất bại, khiến người dùng đi tìm một
 * lỗi không tồn tại. Vì vậy lần thứ hai ghi là `skipped`, có nêu lý do.
 */
function splitDuplicates(items) {
  const seen = new Set();
  const unique = [];
  const duplicates = [];

  for (const item of items) {
    const key = `${item.entityType}:${item.entityId}`;
    if (seen.has(key)) {
      duplicates.push(item);
      continue;
    }
    seen.add(key);
    unique.push(item);
  }

  return { unique, duplicates };
}

class ModerationBulkService {
  get ACTIONS() {
    return ACTIONS;
  }

  get ACTION_KEYS() {
    return ACTION_KEYS;
  }

  get MAX_ITEMS() {
    return MAX_ITEMS;
  }

  normalizeItems(items) {
    return normalizeItems(items);
  }

  groupByEntity(items) {
    return groupByEntity(items);
  }

  /**
   * Khai báo khung hàng loạt.
   *
   * `modules` nói rõ module nào thực thi được hành động nào, để giao diện dựng
   * thanh công cụ mà không phải viết cứng bảng nào - và không phải đoán.
   */
  describe(access = null) {
    return freezeDeep({
      contractVersion: CONTRACT_VERSION,
      maxItems: MAX_ITEMS,
      actions: ACTION_KEYS.map(key => ({
        key,
        label: ACTIONS[key].label,
        permission: ACTIONS[key].permission,
        danger: ACTIONS[key].danger
      })),
      implemented: ACTION_KEYS.length > 0,
      outcomes: Object.values(BULK_OUTCOMES),
      modules: registry.all().map(entry => ({
        entityType: entry.entityType,
        label: entry.label,
        actions: actionRegistry.actionsFor(entry.entityType),
        permissions: buildPermissions(entry.capabilities, access)
      }))
    });
  }

  /**
   * Trạng thái vòng đời HIỆN TẠI của các mục, đọc lại từ máy chủ.
   *
   * MỘT truy vấn cho MỖI module, không phải mỗi mục - dùng đúng
   * findCurrentMany đã dựng ở Sprint B cho tình huống này.
   *
   * Vì sao phải đọc lại: giữa lúc trình duyệt vẽ danh sách và lúc bấm nút, một
   * quản trị viên khác có thể đã khôi phục hoặc xoá vĩnh viễn chính mục đó.
   * Trạng thái hiển thị trên màn hình là ảnh chụp cũ và không được phép tin.
   */
  async _currentStates(groups) {
    const states = new Map();
    await Promise.all(
      Array.from(groups.entries()).map(async ([entityType, ids]) => {
        const rows = await lifecycleEventRepository.findCurrentMany(entityType, ids);
        for (const row of rows) {
          states.set(`${entityType}:${row.entity_id}`, row.lifecycle_state_after || null);
        }
      })
    );
    return states;
  }

  /**
   * Chạy một lô.
   *
   * @param {Array}  items  ['tip:abc'] hoặc [{entityType, entityId}]
   * @param {string} action restore | archive | purge
   * @param {object} access người thao tác, đã do middleware quyết
   */
  async run({ items, action, access }) {
    const definition = ACTIONS[action];
    if (!definition) {
      throw httpError(
        400,
        `Unknown bulk action '${action}'. Available: ${ACTION_KEYS.join(', ')}.`,
        'BULK_UNKNOWN_ACTION'
      );
    }

    const normalized = normalizeItems(items);

    // Module không có trong sổ đăng ký thì loại NGAY, trước khi chạm dữ liệu.
    const unknown = [...new Set(
      normalized.filter(i => !registry.has(i.entityType)).map(i => i.entityType)
    )];
    if (unknown.length) {
      throw httpError(400, `Unknown entity type: ${unknown.join(', ')}.`, 'BULK_UNKNOWN_TYPE');
    }

    return this.dispatch(normalized, definition, access);
  }

  /**
   * Điều phối từng mục.
   *
   * VỀ batch_id VÀ correlation_id:
   *   - `batchId` cấp MỘT lần cho cả lô và truyền vào mọi mục, nên sau này còn
   *     tra lại được đúng những gì một lần bấm đã làm.
   *   - `correlationId` KHÔNG được truyền xuống. Mỗi service tự dựng
   *     LifecycleContext của nó và context tự sinh một correlation_id - nghĩa là
   *     mỗi mục có chuỗi nghiệp vụ riêng, còn các bước bên trong MỘT mục (ví dụ
   *     active -> delete_approved -> trash) vẫn dùng chung một mã. Ép cả lô dùng
   *     chung một correlation_id sẽ xoá mất đúng ranh giới đó.
   */
  async dispatch(items, definition, access) {
    const batchId = lifecycleEngine.newBatchId();
    const { unique, duplicates } = splitDuplicates(items);
    const groups = groupByEntity(unique);

    // Đọc trạng thái hiện tại: 1 truy vấn / module, dùng cho `previousState` và
    // để nhận ra mục đã biến mất giữa chừng.
    const states = await this._currentStates(groups);

    const byKey = new Map();

    for (const [entityType, ids] of groups.entries()) {
      const entry = registry.get(entityType);
      const permissions = buildPermissions(entry.capabilities, access);

      for (const entityId of ids) {
        const key = `${entityType}:${entityId}`;
        const previousState = states.has(key) ? states.get(key) : null;
        const base = { entityType, entityId, previousState };

        // --- Chốt 1: module có khai báo quyền cho hành động này không ------
        if (!permissions[definition.permission]) {
          byKey.set(key, buildItemResult({
            ...base,
            outcome: BULK_OUTCOMES.FAILED,
            status: 403,
            code: 'ACTION_NOT_PERMITTED',
            message: `${entry.label} does not allow ${definition.label.toLowerCase()}.`
          }));
          continue;
        }

        // --- Chốt 2: có đường thực thi cho MỘT mục không ------------------
        if (!actionRegistry.supports(entityType, definition.key)) {
          byKey.set(key, buildItemResult({
            ...base,
            outcome: BULK_OUTCOMES.FAILED,
            status: 501,
            code: 'ACTION_NOT_IMPLEMENTED_FOR_MODULE',
            message: `${entry.label} has no single-item ${definition.label.toLowerCase()} implementation.`
          }));
          continue;
        }

        // --- Thực thi: service -> adapter -> engine -----------------------
        // Quyền và quy tắc nghiệp vụ được kiểm tra LẠI bên trong đường này.
        try {
          await actionRegistry.invoke(entityType, definition.key, entityId, access, { batchId });

          // Trạng thái SAU đọc lại từ nhật ký, không suy từ tên hành động: nếu
          // adapter đã đi một đường khác thì kết quả phải nói ra sự thật đó.
          const after = await lifecycleEventRepository.findCurrent(entityType, entityId);
          byKey.set(key, buildItemResult({
            ...base,
            outcome: BULK_OUTCOMES.SUCCEEDED,
            lifecycleState: after ? after.lifecycle_state_after : null
          }));
        } catch (error) {
          // Adapter/engine từ chối là KẾT QUẢ, không phải sự cố. Ghi lại nguyên
          // văn thông điệp của máy chủ rồi đi tiếp sang mục sau.
          byKey.set(key, buildItemResult({
            ...base,
            outcome: BULK_OUTCOMES.FAILED,
            status: error.status || 500,
            code: error.code || null,
            message: error.message
          }));
          if (!error.status || error.status >= 500) {
            console.error('moderationBulk unexpected error:', entityType, entityId, error);
          }
        }
      }
    }

    for (const item of duplicates) {
      const key = `${item.entityType}:${item.entityId}`;
      byKey.set(`dup:${key}:${byKey.size}`, buildItemResult({
        entityType: item.entityType,
        entityId: item.entityId,
        previousState: states.has(key) ? states.get(key) : null,
        outcome: BULK_OUTCOMES.SKIPPED,
        code: 'DUPLICATE_IN_REQUEST',
        message: 'Duplicate item in the same request.'
      }));
    }

    // Trả kết quả theo ĐÚNG thứ tự người gọi gửi lên, để giao diện đối chiếu
    // được với danh sách nó vừa gửi.
    const ordered = [];
    const usedDuplicates = new Set();
    for (const item of items) {
      const key = `${item.entityType}:${item.entityId}`;
      if (byKey.has(key) && !usedDuplicates.has(key)) {
        ordered.push(byKey.get(key));
        usedDuplicates.add(key);
        continue;
      }
      const dupKey = [...byKey.keys()].find(
        k => k.startsWith(`dup:${key}:`) && !usedDuplicates.has(k)
      );
      if (dupKey) {
        ordered.push(byKey.get(dupKey));
        usedDuplicates.add(dupKey);
      }
    }

    return buildBulkResultDto({
      batchId,
      correlationId: null,
      action: definition.key,
      results: ordered
    });
  }
}

module.exports = new ModerationBulkService();
