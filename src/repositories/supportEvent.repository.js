'use strict';
const { Op } = require('sequelize');
const { sequelize, SupportEvent, User, UserProfile } = require('../models');

/**
 * TẦNG TRUY VẤN DUY NHẤT của lịch sử phiếu hỗ trợ (Feedback + Contact).
 *
 * CHỈ GHI THÊM: ở đây KHÔNG có update() và KHÔNG có destroy(). Đó không phải
 * thiếu sót - đề bài yêu cầu "replies must become read-only history", và cách
 * duy nhất khiến điều đó đúng là không tồn tại đường sửa ngay từ tầng dữ liệu.
 *
 * Repository không biết quy tắc nghiệp vụ nào: ai được trả lời, ghi chú nào là
 * nội bộ, thời gian phản hồi tính ra sao - tất cả nằm ở supportEvent.service và
 * supportCenter.service.
 */
class SupportEventRepository {
  constructor() {
    this.actorInclude = {
      model: User,
      as: 'actor',
      attributes: ['id', 'username', 'email', 'role'],
      required: false,
      include: [{
        model: UserProfile,
        as: 'profile',
        attributes: ['first_name', 'last_name', 'avatar_url'],
        required: false
      }]
    };
  }

  // ------------------------------------------------------------------
  // 1. GHI (chỉ thêm)
  // ------------------------------------------------------------------

  async create(data, options = {}) {
    return SupportEvent.create(data, options);
  }

  // ------------------------------------------------------------------
  // 2. ĐỌC LỊCH SỬ CỦA MỘT PHIẾU
  // ------------------------------------------------------------------

  /**
   * Mọi sự kiện của một phiếu, cũ -> mới.
   *
   * `includeInternal` do SERVICE quyết định từ quyền người xem, không bao giờ
   * nhận thẳng từ query string - nếu không một tham số URL sẽ mở được ghi chú
   * nội bộ cho người gửi.
   */
  async findForTicket(ticketType, ticketId, { includeInternal = false, eventTypes = null } = {}) {
    const where = { ticket_type: ticketType, ticket_id: ticketId };
    if (!includeInternal) where.is_internal = false;
    if (eventTypes && eventTypes.length) where.event_type = { [Op.in]: eventTypes };

    return SupportEvent.findAll({
      where,
      include: [this.actorInclude],
      // Sắp theo `seq` (thứ tự GHI do MySQL cấp), KHÔNG theo created_at: nhiều
      // sự kiện của cùng một thao tác trùng mốc thời gian, và khi đó created_at
      // cho ra thứ tự bất kỳ - đã quan sát được cảnh hai câu trả lời bị đảo.
      order: [['seq', 'ASC']]
    });
  }

  /**
   * Lịch sử cho NHIỀU phiếu một lượt.
   *
   * Dùng khi trang danh sách cần đếm số câu trả lời của từng dòng: một truy vấn
   * cho cả trang thay vì N truy vấn trong vòng lặp (cùng bài học N+1 với
   * contest.repository).
   */
  async findForTickets(ticketType, ticketIds, { includeInternal = false, eventTypes = null } = {}) {
    if (!ticketIds || !ticketIds.length) return [];

    const where = { ticket_type: ticketType, ticket_id: { [Op.in]: ticketIds } };
    if (!includeInternal) where.is_internal = false;
    if (eventTypes && eventTypes.length) where.event_type = { [Op.in]: eventTypes };

    return SupportEvent.findAll({
      where,
      include: [this.actorInclude],
      // Sắp theo `seq` (thứ tự GHI do MySQL cấp), KHÔNG theo created_at: nhiều
      // sự kiện của cùng một thao tác trùng mốc thời gian, và khi đó created_at
      // cho ra thứ tự bất kỳ - đã quan sát được cảnh hai câu trả lời bị đảo.
      order: [['seq', 'ASC']]
    });
  }

  /** Số câu trả lời của từng phiếu trong một trang - dùng cho cột "Replies". */
  async countRepliesFor(ticketType, ticketIds) {
    if (!ticketIds || !ticketIds.length) return {};

    const rows = await SupportEvent.findAll({
      attributes: ['ticket_id', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      where: {
        ticket_type: ticketType,
        ticket_id: { [Op.in]: ticketIds },
        event_type: SupportEvent.EVENTS.REPLIED
      },
      group: ['ticket_id'],
      raw: true
    });

    const map = {};
    rows.forEach(r => { map[r.ticket_id] = Number(r.total) || 0; });
    return map;
  }

  // ------------------------------------------------------------------
  // 3. THỐNG KÊ THỜI GIAN PHẢN HỒI
  // ------------------------------------------------------------------

  /**
   * Thời gian phản hồi ĐẦU TIÊN trung bình, tính bằng giây.
   *
   * Đo từ lúc phiếu được gửi ('submitted') tới câu trả lời ĐẦU TIÊN của phiếu
   * đó - dùng MIN(replied.created_at), nếu không một phiếu được trả lời ba lần
   * sẽ bị tính ba lần và kéo lệch số trung bình.
   *
   * Tính bằng SQL chứ không tải sự kiện về rồi trừ trong JavaScript: bảng này
   * chỉ có tăng, và cộng ở tầng ứng dụng sẽ hỏng ngay khi nó lớn lên.
   */
  async averageFirstResponseSeconds(ticketType = null) {
    const [row] = await sequelize.query(`
      SELECT AVG(TIMESTAMPDIFF(SECOND, s.submitted_at, r.first_reply_at)) AS avg_seconds,
             COUNT(*) AS measured
      FROM (
        SELECT ticket_type, ticket_id, MIN(created_at) AS submitted_at
        FROM support_events
        WHERE event_type = 'submitted' ${ticketType ? 'AND ticket_type = :ticketType' : ''}
        GROUP BY ticket_type, ticket_id
      ) s
      JOIN (
        SELECT ticket_type, ticket_id, MIN(created_at) AS first_reply_at
        FROM support_events
        WHERE event_type = 'replied' ${ticketType ? 'AND ticket_type = :ticketType' : ''}
        GROUP BY ticket_type, ticket_id
      ) r
        ON r.ticket_type = s.ticket_type AND r.ticket_id = s.ticket_id
      WHERE r.first_reply_at >= s.submitted_at
    `, {
      replacements: ticketType ? { ticketType } : {},
      type: sequelize.QueryTypes.SELECT
    });

    return {
      averageSeconds: row && row.avg_seconds !== null ? Number(row.avg_seconds) : null,
      measured: row ? Number(row.measured) || 0 : 0
    };
  }

  /**
   * Thời gian XỬ LÝ XONG trung bình, tính bằng giây.
   *
   * Đo tới lần ĐẦU TIÊN phiếu chuyển sang 'resolved' hoặc 'archived'. Dùng MIN
   * vì một phiếu có thể đi resolved -> in_progress -> resolved; lần đóng đầu
   * tiên mới là thứ phản ánh tốc độ xử lý.
   */
  async averageResolutionSeconds(ticketType = null) {
    const [row] = await sequelize.query(`
      SELECT AVG(TIMESTAMPDIFF(SECOND, s.submitted_at, c.closed_at)) AS avg_seconds,
             COUNT(*) AS measured
      FROM (
        SELECT ticket_type, ticket_id, MIN(created_at) AS submitted_at
        FROM support_events
        WHERE event_type = 'submitted' ${ticketType ? 'AND ticket_type = :ticketType' : ''}
        GROUP BY ticket_type, ticket_id
      ) s
      JOIN (
        SELECT ticket_type, ticket_id, MIN(created_at) AS closed_at
        FROM support_events
        WHERE event_type = 'status_changed'
          AND to_status IN ('resolved', 'archived')
          ${ticketType ? 'AND ticket_type = :ticketType' : ''}
        GROUP BY ticket_type, ticket_id
      ) c
        ON c.ticket_type = s.ticket_type AND c.ticket_id = s.ticket_id
      WHERE c.closed_at >= s.submitted_at
    `, {
      replacements: ticketType ? { ticketType } : {},
      type: sequelize.QueryTypes.SELECT
    });

    return {
      averageSeconds: row && row.avg_seconds !== null ? Number(row.avg_seconds) : null,
      measured: row ? Number(row.measured) || 0 : 0
    };
  }

  /** Tổng số thông báo đã phát đi, tách theo kênh - dùng cho thẻ Notifications. */
  async countNotificationsByChannel() {
    const rows = await SupportEvent.findAll({
      attributes: ['ticket_type', 'channel', [sequelize.fn('COUNT', sequelize.col('id')), 'total']],
      where: { event_type: SupportEvent.EVENTS.NOTIFIED },
      group: ['ticket_type', 'channel'],
      raw: true
    });
    return rows.map(r => ({
      ticketType: r.ticket_type,
      channel: r.channel,
      total: Number(r.total) || 0
    }));
  }
}

module.exports = new SupportEventRepository();
