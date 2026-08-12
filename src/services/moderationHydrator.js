'use strict';
const registry = require('./moderationRegistry');
const { LifecycleEvent } = require('../models');
const { buildModerationItem, toPlain } = require('../dtos/moderation');

/**
 * TẦNG BỒI DỮ LIỆU XUYÊN MODULE (Epic 1, Sprint C Phần 2, Nhiệm vụ 2).
 *
 * Một dòng lifecycle_events chỉ nói "recipe:abc đang ở trash". Muốn hiện ra màn
 * hình còn cần tiêu đề, chủ sở hữu, trạng thái xuất bản - những thứ nằm ở bảng
 * của module.
 *
 * ĐƯỜNG ĐI ĐÚNG:
 *      20 sự kiện -> gom theo entity_type -> 3 nhóm -> 3 truy vấn -> ghép lại
 * ĐƯỜNG ĐI SAI (chính là lỗi N+1 đã gặp ở supportEvent trước Sprint 7 Phần 4):
 *      20 sự kiện -> 20 lần findById -> 20 truy vấn
 *
 * Số truy vấn ở đây luôn bằng SỐ MODULE CÓ MẶT TRÊN TRANG, tối đa 11, và không
 * phụ thuộc vào số dòng. Một trang 100 dòng toàn công thức vẫn chỉ tốn 1 truy vấn.
 *
 * Sprint C Phần 2.5: tầng này là nơi DUY NHẤT dựng ModerationItem (Nhiệm vụ 11 -
 * "Hydrators populate DTOs"). Bản ghi Sequelize dừng lại ở đây và không đi tiếp
 * lên trên dưới bất kỳ hình thức nào.
 *
 * Tầng này KHÔNG biết nội dung của module nào: nó gọi repository qua sổ đăng ký
 * và gọi hàm hydrate của chính module đó. Không có `if (entityType === ...)`.
 */

/** Gom sự kiện theo entity_type -> danh sách id không trùng. */
function groupIdsByType(events) {
  const groups = new Map();
  for (const event of events) {
    const type = event.entity_type;
    if (!groups.has(type)) groups.set(type, new Set());
    groups.get(type).add(event.entity_id);
  }
  return groups;
}

/**
 * Khuôn TRUNG GIAN của phần thực thể - đầu vào của ModerationItem, không phải
 * thứ đi ra API. Nó giữ đúng những gì `entry.hydrate` sinh ra cộng với mấy cột
 * chung mà mọi bảng có vòng đời đều có.
 *
 * `deletedAt` lấy trực tiếp từ cột paranoid: đó là cơ chế xoá mềm NẰM DƯỚI
 * lifecycle_state = 'trash', không phải một trạng thái thứ hai. Giữ lại để màn
 * hình đối chiếu được hai nguồn và phát hiện lệch.
 */
function toEntityShape(entry, row) {
  const plain = toPlain(row);
  return {
    ...entry.hydrate(plain),
    id: plain.id,
    lifecycleStateOnRow: plain.lifecycle_state ?? null,
    deletedAt: plain.deleted_at ?? null,
    updatedAt: plain.updated_at ?? null,
    createdAt: plain.created_at ?? null
  };
}

class ModerationHydrator {
  /**
   * Bồi dữ liệu cho một trang sự kiện -> mảng ModerationItem đã đóng băng.
   *
   * Thứ tự đầu vào được GIỮ NGUYÊN: hàng đợi đã sắp ở tầng repository và tầng
   * này không được phép sắp lại - sắp lại ở đây sẽ khiến `sort` mà API tự khai
   * báo trở thành lời nói dối.
   */
  async hydrateEvents(events, access = null) {
    if (!events || !events.length) return [];

    const groups = groupIdsByType(events);

    /**
     * Chạy song song từng nhóm: các module không liên quan nhau nên không có lý
     * do để nhóm sau chờ nhóm trước. Promise.all trên tối đa 11 nhóm.
     */
    const loaded = await Promise.all(
      Array.from(groups.entries()).map(async ([entityType, idSet]) => {
        const entry = registry.get(entityType);
        // entity_type lạ (module đã gỡ, hoặc dòng mồ côi): không có repository
        // để hỏi. Trả về map rỗng và để phần ghép đánh dấu `missing`.
        if (!entry) return [entityType, new Map()];

        const ids = Array.from(idSet);
        const rows = await entry.repository[registry.BATCH_LOADER](ids);
        const byId = new Map();
        for (const row of rows) {
          const shape = toEntityShape(entry, row);
          byId.set(String(shape.id), shape);
        }
        return [entityType, byId];
      })
    );

    const index = new Map(loaded);

    return events.map(event => {
      const plainEvent = toPlain(event);
      const byId = index.get(plainEvent.entity_type);
      const entity = byId ? byId.get(String(plainEvent.entity_id)) || null : null;
      const entry = registry.get(plainEvent.entity_type);

      return buildModerationItem(
        plainEvent, entity, entry, access, LifecycleEvent.LABELS
      );
    });
  }

  /**
   * Phần thực thể của MỘT mục - dùng ở đầu khung nhìn Timeline.
   * Trả khuôn TRUNG GIAN, không phải DTO: Timeline DTO tự dựng phần `entity`
   * của nó, nên dựng sẵn ở đây sẽ thành hai nơi cùng quyết định một hình dạng.
   */
  async hydrateOne(entityType, entityId) {
    const entry = registry.get(entityType);
    if (!entry) return null;

    const rows = await entry.repository[registry.BATCH_LOADER]([entityId]);
    if (!rows || !rows.length) return null;
    return toEntityShape(entry, rows[0]);
  }
}

module.exports = new ModerationHydrator();
