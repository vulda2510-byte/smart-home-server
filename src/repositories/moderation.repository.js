'use strict';
const { Op } = require('sequelize');
const { sequelize, LifecycleEvent } = require('../models');

/**
 * TỔNG HỢP VÒNG ĐỜI XUYÊN MODULE (Epic 1, Sprint C Phần 2).
 *
 * Ranh giới với lifecycleEvent.repository - hai file, hai việc khác nhau:
 *
 *   lifecycleEvent.repository  ghi sự kiện, đọc theo MỘT thực thể (timeline,
 *                              dòng hiện hành, lô, chuỗi nghiệp vụ).
 *   moderation.repository      CHỈ ĐỌC, tổng hợp NHIỀU module trong một truy
 *                              vấn: hàng đợi, phân trang, bộ lọc, đếm gộp.
 *
 * File này KHÔNG có create/update/destroy - Moderation Center không bao giờ
 * được viết vào nhật ký vòng đời; chỉ engine mới được, và chỉ qua adapter.
 *
 * Cũng KHÔNG có ở đây: hydration (tra tiêu đề của thực thể), quy tắc nghiệp vụ,
 * quy tắc phân quyền, chuyển trạng thái. `entityTypes` luôn do service truyền
 * xuống sau khi đã quy chiếu quyền người xem - không bao giờ nhận thẳng từ query
 * string, cùng nguyên tắc với lifecycleEvent.repository.findByLifecycleState.
 */

const { SORT_FIELDS, DEFAULT_SORT } = require('../dtos/moderation/contract');

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 20;

/**
 * Đổi phần `sort` của hợp đồng thành mệnh đề ORDER BY.
 *
 * Chỉ nhận trường đã được đánh dấu `supported` trong hợp đồng; trường khác đã bị
 * chặn từ tầng dựng bộ lọc bằng lỗi 400, nên tới đây thì rơi về mặc định là
 * đúng chứ không phải che lỗi.
 *
 * `seq` LUÔN là khoá phụ. Không có nó thì hai dòng cùng entity_type - hoặc cùng
 * created_at tới mili-giây - sẽ trả về thứ tự bất kỳ, và cùng một trang tải hai
 * lần cho ra hai kết quả khác nhau. Đây đúng là lỗi đã gặp ở Sprint 7 Phần 4.
 */
function buildOrder(sort) {
  const chosen = sort && SORT_FIELDS[sort.field] && SORT_FIELDS[sort.field].supported
    ? sort
    : DEFAULT_SORT;

  const direction = String(chosen.direction).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  const column = SORT_FIELDS[chosen.field].column;

  if (column === 'seq') return [['seq', direction]];
  return [[column, direction], ['seq', 'DESC']];
}

function clampLimit(limit) {
  return Math.min(Math.max(parseInt(limit, 10) || DEFAULT_LIMIT, 1), MAX_LIMIT);
}

function clampPage(page) {
  return Math.max(parseInt(page, 10) || 1, 1);
}

class ModerationRepository {
  // ------------------------------------------------------------------
  // 1. HÀNG ĐỢI - đọc theo cờ hiện hành
  //
  //    Mọi hàng đợi đều lọc is_current = true. Đó chính là lý do cột này tồn
  //    tại: Sprint A Quyết định 1 bỏ bảng lifecycle_records, nên nếu không đi
  //    qua chỉ mục này thì mỗi lần mở hàng đợi phải UNION 11 bảng thực thể.
  // ------------------------------------------------------------------

  /**
   * Các mục đang ở MỘT TRONG các trạng thái vòng đời cho trước.
   *
   * Nhận mảng `states` chứ không phải một chuỗi: Moderation cần "trash HOẶC
   * archived" trong một truy vấn, và một hàm nhận mảng thì không cần thêm hàm
   * thứ hai khi hàng đợi mới xuất hiện.
   */
  async findCurrentByStates(states, {
    entityTypes = null,
    actorId = null,
    from = null,
    to = null,
    page = 1,
    limit = DEFAULT_LIMIT,
    sort = null
  } = {}) {
    const list = Array.isArray(states) ? states : [states];
    if (!list.length) return { count: 0, rows: [] };

    const where = {
      is_current: true,
      lifecycle_state_after: { [Op.in]: list }
    };
    if (entityTypes && entityTypes.length) where.entity_type = { [Op.in]: entityTypes };
    if (actorId) where.actor_id = actorId;
    this._applyDateRange(where, from, to);

    const safeLimit = clampLimit(limit);
    const safePage = clampPage(page);

    return LifecycleEvent.findAndCountAll({
      where,
      order: buildOrder(sort),
      limit: safeLimit,
      offset: (safePage - 1) * safeLimit
    });
  }

  // ------------------------------------------------------------------
  // 2. DÒNG SỰ KIỆN - đọc theo thứ tự ghi
  // ------------------------------------------------------------------

  /**
   * Sự kiện gần nhất, mới -> cũ.
   *
   * Sắp theo `seq` chứ không theo created_at: nhiều sự kiện của cùng một thao
   * tác trùng mốc thời gian tới mili-giây và khi đó created_at cho ra thứ tự bất
   * kỳ (lỗi đã quan sát ở Sprint 7 Phần 4, đã sửa bằng cột seq).
   */
  async findRecentEvents({
    entityTypes = null,
    categories = null,
    eventTypes = null,
    lifecycleStates = null,
    actorId = null,
    from = null,
    to = null,
    page = 1,
    limit = DEFAULT_LIMIT,
    sort = null
  } = {}) {
    const where = {};
    if (entityTypes && entityTypes.length) where.entity_type = { [Op.in]: entityTypes };
    if (categories && categories.length) where.event_category = { [Op.in]: categories };
    if (eventTypes && eventTypes.length) where.event_type = { [Op.in]: eventTypes };
    if (lifecycleStates && lifecycleStates.length) {
      where.lifecycle_state_after = { [Op.in]: lifecycleStates };
    }
    if (actorId) where.actor_id = actorId;
    this._applyDateRange(where, from, to);

    const safeLimit = clampLimit(limit);
    const safePage = clampPage(page);

    return LifecycleEvent.findAndCountAll({
      where,
      order: buildOrder(sort),
      limit: safeLimit,
      offset: (safePage - 1) * safeLimit
    });
  }

  /** Toàn bộ sự kiện của MỘT thực thể, cũ -> mới. Dùng cho khung nhìn hợp nhất. */
  async findEntityTimeline(entityType, entityId, { categories = null } = {}) {
    const where = { entity_type: entityType, entity_id: entityId };
    if (categories && categories.length) where.event_category = { [Op.in]: categories };

    return LifecycleEvent.findAll({ where, order: [['seq', 'ASC']] });
  }

  // ------------------------------------------------------------------
  // 3. ĐẾM GỘP
  //
  //    Một truy vấn GROUP BY thay cho một vòng lặp đếm từng module. Bảng thống
  //    kê của Moderation Center gọi đúng ba hàm dưới đây, không hơn.
  // ------------------------------------------------------------------

  /** Đếm theo (module, trạng thái hiện hành) - nguồn của mọi ô số liệu. */
  async countCurrentGrouped({ entityTypes = null } = {}) {
    const where = { is_current: true };
    if (entityTypes && entityTypes.length) where.entity_type = { [Op.in]: entityTypes };

    const rows = await LifecycleEvent.findAll({
      attributes: [
        'entity_type',
        'lifecycle_state_after',
        [sequelize.fn('COUNT', sequelize.col('id')), 'total']
      ],
      where,
      group: ['entity_type', 'lifecycle_state_after'],
      raw: true
    });

    return rows.map(r => ({
      entityType: r.entity_type,
      lifecycleState: r.lifecycle_state_after,
      total: Number(r.total) || 0
    }));
  }

  /** Đếm sự kiện theo nhóm (transition / failure / permission / automation). */
  async countByCategory({ entityTypes = null, from = null, to = null } = {}) {
    const where = {};
    if (entityTypes && entityTypes.length) where.entity_type = { [Op.in]: entityTypes };
    this._applyDateRange(where, from, to);

    const rows = await LifecycleEvent.findAll({
      attributes: ['event_category', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      where,
      group: ['event_category'],
      raw: true
    });

    return rows.map(r => ({ category: r.event_category, total: Number(r.total) || 0 }));
  }

  /** Tổng số sự kiện đã ghi theo từng module - phần "phân bố theo module". */
  async countEventsByModule({ entityTypes = null, from = null, to = null } = {}) {
    const where = {};
    if (entityTypes && entityTypes.length) where.entity_type = { [Op.in]: entityTypes };
    this._applyDateRange(where, from, to);

    const rows = await LifecycleEvent.findAll({
      attributes: ['entity_type', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      where,
      group: ['entity_type'],
      raw: true
    });

    return rows.map(r => ({ entityType: r.entity_type, total: Number(r.total) || 0 }));
  }

  // ------------------------------------------------------------------

  /**
   * Khoảng thời gian dùng chung.
   * Đặt lên created_at chứ không lên seq: seq là thứ tự ghi, không phải thời
   * gian, nên lọc "7 ngày gần đây" theo seq sẽ sai ngay khi có một đợt ghi dồn.
   */
  _applyDateRange(where, from, to) {
    if (!from && !to) return where;
    where.created_at = {};
    if (from) where.created_at[Op.gte] = from;
    if (to) where.created_at[Op.lte] = to;
    return where;
  }
}

module.exports = new ModerationRepository();
module.exports.MAX_LIMIT = MAX_LIMIT;
module.exports.DEFAULT_LIMIT = DEFAULT_LIMIT;
