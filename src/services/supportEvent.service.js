'use strict';

const crypto = require('crypto');
const supportEventRepository = require('../repositories/supportEvent.repository');
const announcementService = require('./announcement.service');
const mail = require('../config/mail');
const logger = require('../config/logger');
const { SupportEvent, Announcement } = require('../models');

/**
 * ==================================================================
 * SUPPORT EVENT (Sprint 7, Phần 4) - lịch sử + thông báo DÙNG CHUNG
 * ==================================================================
 *
 * Đây là tầng mà Feedback và Contact CÙNG gọi. Trước Phần 4, mỗi module tự viết
 * lấy phần thông báo của mình (notifyReply / notifyReceipt) - hai đoạn gần giống
 * nhau, và mỗi lần thêm một sự kiện lại phải sửa hai chỗ. Phần 4 gom về đây.
 *
 * HAI TRÁCH NHIỆM, CỐ Ý ĐI CÙNG NHAU:
 *   1. GHI LỊCH SỬ  - mọi thứ xảy ra với phiếu đều để lại một dòng.
 *   2. PHÁT THÔNG BÁO - và ghi lại chính việc đã phát đó.
 * Gộp vào một chỗ vì đó là cách duy nhất bảo đảm "không thông báo trùng":
 * mỗi sự kiện đáng báo đi qua ĐÚNG MỘT lời gọi notify(), và notify() luôn tự
 * ghi lại dấu vết. Nếu hai tầng khác nhau cùng có quyền gửi thì không ai bảo
 * đảm được điều đó nữa.
 *
 * KHÔNG DỰNG LẠI HẠ TẦNG THÔNG BÁO:
 *   Thành viên -> announcementService.emit (kênh website + email). Tuỳ chọn
 *                 nhận email do deliver() tôn trọng sẵn, nên ở ĐÂY không có một
 *                 dòng nào đọc allow_email_announcements - nếu có, sẽ thành hai
 *                 nơi cùng quyết định một quy tắc.
 *   Khách      -> config/mail. Không có tài khoản thì không có hộp thư trên web.
 *
 * BẤT BIẾN: lịch sử CHỈ ĐƯỢC GHI THÊM. Service này không có hàm sửa hay xoá một
 * sự kiện, và repository bên dưới cũng không.
 */

const TICKET = SupportEvent.TICKET_TYPES;
const EVENTS = SupportEvent.EVENTS;

class SupportEventService {
  get TICKET_TYPES() { return TICKET; }
  get EVENTS() { return EVENTS; }

  newId() {
    return `sve-${crypto.randomUUID()}`;
  }

  normalizeText(value, max) {
    if (value === undefined || value === null) return null;
    const text = String(value).trim();
    if (!text) return null;
    return text.length > max ? text.slice(0, max) : text;
  }

  // ==================================================================
  // 1. GHI SỰ KIỆN
  // ==================================================================

  /**
   * Lối ghi DUY NHẤT. Mọi hàm record* bên dưới đều đi qua đây.
   *
   * Ghi lịch sử hỏng KHÔNG được làm hỏng hành động chính: người dùng đã gửi
   * được phiếu thì việc timeline thiếu một dòng không đáng để trả về lỗi 500.
   * Vì vậy hàm này nuốt lỗi và chỉ ghi log.
   */
  async record({
    ticketType, ticketId, eventType, actorId = null, message = null,
    fromStatus = null, toStatus = null,
    channel = null, recipient = null, announcementId = null
  }) {
    try {
      return await supportEventRepository.create({
        id: this.newId(),
        ticket_type: ticketType,
        ticket_id: ticketId,
        event_type: eventType,
        actor_id: actorId || null,
        message: message === null ? null : this.normalizeText(message, 20000),
        // Nội bộ hay không do BẢNG khai báo ở model quyết định, không do nơi gọi
        // tự truyền vào - nếu không, một lời gọi quên cờ sẽ lộ ghi chú nội bộ.
        is_internal: SupportEvent.INTERNAL_EVENTS.includes(eventType),
        from_status: fromStatus,
        to_status: toStatus,
        channel,
        recipient,
        announcement_id: announcementId
      });
    } catch (error) {
      logger.error(`[support-event] record failed (${ticketType}/${ticketId}/${eventType}): ${error.message}`);
      return null;
    }
  }

  recordSubmitted(ticketType, ticketId, actorId) {
    return this.record({ ticketType, ticketId, eventType: EVENTS.SUBMITTED, actorId });
  }

  recordStatusChanged(ticketType, ticketId, actorId, fromStatus, toStatus) {
    return this.record({
      ticketType, ticketId, eventType: EVENTS.STATUS_CHANGED, actorId, fromStatus, toStatus
    });
  }

  recordReplied(ticketType, ticketId, actorId, message) {
    return this.record({ ticketType, ticketId, eventType: EVENTS.REPLIED, actorId, message });
  }

  /** Ghi chú nội bộ - model tự đánh dấu is_internal, không bao giờ ra ngoài. */
  recordNote(ticketType, ticketId, actorId, message) {
    return this.record({ ticketType, ticketId, eventType: EVENTS.NOTE_ADDED, actorId, message });
  }

  recordWithdrawn(ticketType, ticketId, actorId) {
    return this.record({ ticketType, ticketId, eventType: EVENTS.WITHDRAWN, actorId });
  }

  // ==================================================================
  // 2. PHÁT THÔNG BÁO (và ghi lại)
  // ==================================================================

  /**
   * Gửi MỘT thông báo cho người gửi phiếu, rồi ghi đúng MỘT dòng 'notified'.
   *
   * Đây là điểm phát DUY NHẤT của cả Feedback lẫn Contact. Hai nhánh loại trừ
   * nhau hoàn toàn - thành viên đi đường announcement, khách đi đường email -
   * nên không tồn tại đường nào khiến một người nhận hai lần cùng một tin.
   *
   * `guestEmail` chỉ được dùng khi KHÔNG có userId. Nếu phiếu do thành viên gửi
   * thì mọi giá trị guest_* bị bỏ qua, đúng như lúc tạo phiếu.
   *
   * Gửi hỏng KHÔNG được làm hỏng hành động đã hoàn tất (đã lưu câu trả lời, đã
   * đổi trạng thái). Vì vậy toàn bộ thân hàm nằm trong try/catch.
   */
  async notify({ ticketType, ticketId, userId = null, guestEmail = null, title, content }) {
    if (!title || !content) return null;

    try {
      // --- Thành viên: hộp thư trên web (+ email nếu họ cho phép) ---
      if (userId) {
        const announcement = await announcementService.emit({
          type: Announcement.TYPES.SYSTEM,
          userId,
          sourceType: ticketType,   // 'feedback' | 'contact'
          sourceId: ticketId,
          title,
          content,
          // deliver() tự hạ xuống chỉ-website khi người dùng đã tắt email.
          channel: Announcement.CHANNELS.WEBSITE_EMAIL
        });

        // emit() trả null khi bị chặn (thiếu tiêu đề, lỗi nội bộ). Không ghi
        // 'notified' trong trường hợp đó - lịch sử phải phản ánh thứ THẬT SỰ đã
        // gửi, nếu không Notification History sẽ nói dối người dùng.
        if (!announcement) return null;

        await this.record({
          ticketType, ticketId, eventType: EVENTS.NOTIFIED,
          message: title,
          channel: Announcement.CHANNELS.WEBSITE_EMAIL,
          announcementId: announcement.id
        });
        return announcement;
      }

      // --- Khách: chỉ có email ---
      if (guestEmail) {
        await mail.send({ to: guestEmail, subject: title, text: content });
        await this.record({
          ticketType, ticketId, eventType: EVENTS.NOTIFIED,
          message: title,
          channel: Announcement.CHANNELS.EMAIL,
          recipient: guestEmail
        });
        return true;
      }

      // Không có đường liên lạc nào (khách không để lại email) - im lặng.
      return null;
    } catch (error) {
      logger.error(`[support-event] notify failed (${ticketType}/${ticketId}): ${error.message}`);
      return null;
    }
  }

  // ==================================================================
  // 3. NỘI DUNG THÔNG BÁO
  // ==================================================================

  /**
   * Một chỗ duy nhất soạn lời cho cả hai module.
   *
   * `label` là tên module hiển thị ('feedback' / 'contact request'), nên câu chữ
   * đúng ngữ cảnh mà không phải viết hai bộ mẫu song song.
   */
  messages(label, ticket, extra = {}) {
    const Label = label.charAt(0).toUpperCase() + label.slice(1);
    const subjectLine = extra.subject ? `\nSubject: ${extra.subject}` : '';

    return {
      submitted: {
        title: `We received your ${label} ${ticket}`,
        content: `Thank you for contacting James Thew.\n\n`
          + `We have received your ${label} and our support team will review it shortly.\n\n`
          + `Ticket: ${ticket}${subjectLine}\n\n`
          + `Please keep this ticket number for your records.`
      },
      replied: {
        title: `Reply to your ${label} ${ticket}`,
        content: `Our support team has replied to your ${label} (${ticket}).${subjectLine}\n\n`
          + `${extra.reply || ''}`
      },
      status_changed: {
        title: `${Label} ${ticket} is now ${extra.statusLabel}`,
        content: `The status of your ${label} (${ticket}) has changed`
          + `${extra.fromLabel ? ` from ${extra.fromLabel}` : ''} to ${extra.statusLabel}.${subjectLine}`
      },
      archived: {
        title: `${Label} ${ticket} has been archived`,
        content: `Your ${label} (${ticket}) has been archived by our support team.${subjectLine}\n\n`
          + `Archiving closes the ticket. If you still need help, please open a new one.`
      }
    };
  }

  // ==================================================================
  // 4. TRÌNH BÀY LỊCH SỬ
  // ==================================================================

  plain(row) {
    if (!row) return null;
    return typeof row.toJSON === 'function' ? row.toJSON() : row;
  }

  actorNameOf(row) {
    const actor = row.actor || null;
    if (!actor) return null;
    const profile = actor.profile || null;
    const full = profile ? [profile.first_name, profile.last_name].filter(Boolean).join(' ') : '';
    return full || actor.username;
  }

  /**
   * Một dòng lịch sử ở dạng view dùng được.
   *
   * Liệt kê TỪNG trường được phép ra ngoài thay vì trải cả dòng rồi xoá bớt -
   * cùng nguyên tắc với presentForOwner của Feedback / Contact.
   */
  present(row) {
    const plain = this.plain(row);
    if (!plain) return null;

    return {
      id: plain.id,
      eventType: plain.event_type,
      label: SupportEvent.LABELS[plain.event_type] || plain.event_type,
      actorName: this.actorNameOf(plain),
      message: plain.message || null,
      fromStatus: plain.from_status || null,
      toStatus: plain.to_status || null,
      channel: plain.channel || null,
      recipient: plain.recipient || null,
      isInternal: !!plain.is_internal,
      createdAt: plain.created_at
    };
  }

  /**
   * Timeline của một phiếu.
   *
   * `includeInternal` là quyền của NGƯỜI XEM, do nơi gọi truyền xuống sau khi đã
   * kiểm tra admin - không bao giờ suy từ tham số URL.
   */
  async timeline(ticketType, ticketId, { includeInternal = false } = {}) {
    const rows = await supportEventRepository.findForTicket(ticketType, ticketId, { includeInternal });
    return rows.map(r => this.present(r));
  }

  /** Lịch sử trả lời, cũ -> mới. Không bao giờ chứa ghi chú nội bộ. */
  async replies(ticketType, ticketId) {
    const rows = await supportEventRepository.findForTicket(ticketType, ticketId, {
      includeInternal: false,
      eventTypes: [EVENTS.REPLIED]
    });
    return rows.map(r => this.present(r));
  }

  /** Lịch sử thông báo đã phát cho phiếu này (cả web lẫn email). */
  async notifications(ticketType, ticketId) {
    const rows = await supportEventRepository.findForTicket(ticketType, ticketId, {
      includeInternal: false,
      eventTypes: [EVENTS.NOTIFIED]
    });
    return rows.map(r => this.present(r));
  }

  /**
   * Ba khung nhìn trong MỘT lần đọc bảng.
   *
   * Trang Profile và khung chi tiết của admin đều cần cả ba cùng lúc; gọi ba hàm
   * trên sẽ quét bảng ba lần cho cùng một phiếu.
   */
  async history(ticketType, ticketId, { includeInternal = false } = {}) {
    const rows = await supportEventRepository.findForTicket(ticketType, ticketId, { includeInternal });
    const all = rows.map(r => this.present(r));

    return {
      timeline: all,
      replies: all.filter(e => e.eventType === EVENTS.REPLIED),
      notifications: all.filter(e => e.eventType === EVENTS.NOTIFIED)
    };
  }

  /** Số câu trả lời của từng phiếu trong một trang danh sách. */
  async replyCounts(ticketType, ticketIds) {
    return supportEventRepository.countRepliesFor(ticketType, ticketIds);
  }
}

module.exports = new SupportEventService();
