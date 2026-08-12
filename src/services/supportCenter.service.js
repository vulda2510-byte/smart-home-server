'use strict';

const feedbackService = require('./feedback.service');
const contactService = require('./contact.service');
const supportEventRepository = require('../repositories/supportEvent.repository');
const { Feedback, Contact } = require('../models');

/**
 * ==================================================================
 * SUPPORT CENTER (Sprint 7, Phần 4) - bảng số liệu hợp nhất
 * ==================================================================
 *
 * Service này KHÔNG tự truy vấn bảng feedbacks / contacts. Nó gọi lại
 * feedbackService.getSummary và contactService.getSummary - hai hàm đã tồn tại
 * từ Phần 2 và Phần 3 - rồi cộng kết quả.
 *
 * Vì sao quan trọng: bộ lọc, phạm vi quản trị (loại phiếu đã rút) và cách đếm
 * đều đã được định nghĩa MỘT LẦN trong hai service đó. Nếu ở đây viết lại truy
 * vấn riêng thì con số trên trang Support Center sẽ trôi khỏi con số trên trang
 * Feedback và trang Contact ngay lần đầu ai đó sửa một bộ lọc.
 *
 * Thứ DUY NHẤT được tính mới ở đây là hai chỉ số chỉ có nghĩa khi nhìn cả hai
 * module cùng lúc: thời gian phản hồi đầu tiên và thời gian xử lý xong - và cả
 * hai đều đọc từ support_events, bảng lịch sử dùng chung.
 *
 * QUYỀN: mọi lối vào đều đi qua assertIsAdmin của hai service con, nên không có
 * chốt chặn thứ hai (và có thể lệch) được dựng ở đây.
 */

/**
 * Trạng thái nào là ĐANG MỞ, trạng thái nào là ĐÃ ĐÓNG.
 *
 * Khai báo thành dữ liệu vì cả Feedback lẫn Contact dùng chung bộ trạng thái từ
 * Phần 3. 'spam' KHÔNG nằm ở cả hai nhóm: nó không phải việc đang chờ xử lý,
 * cũng không phải việc đã giải quyết - gộp nó vào một trong hai nhóm sẽ làm hỏng
 * ý nghĩa của cả hai con số.
 */
const OPEN_STATUSES = ['new', 'in_progress'];
const CLOSED_STATUSES = ['resolved', 'archived'];

class SupportCenterService {
  /**
   * Đổi số giây sang chuỗi người đọc được.
   *
   * Làm ở SERVER để trang quản trị và mọi nơi khác hiển thị cùng một cách - nếu
   * để client tự định dạng thì mỗi trang sẽ làm tròn một kiểu.
   */
  formatDuration(seconds) {
    if (seconds === null || seconds === undefined || Number.isNaN(Number(seconds))) return null;

    const total = Math.max(0, Math.round(Number(seconds)));
    if (total < 60) return `${total}s`;

    const minutes = Math.floor(total / 60);
    if (minutes < 60) return `${minutes}m`;

    const hours = Math.floor(minutes / 60);
    const restMinutes = minutes % 60;
    if (hours < 24) return restMinutes ? `${hours}h ${restMinutes}m` : `${hours}h`;

    const days = Math.floor(hours / 24);
    const restHours = hours % 24;
    return restHours ? `${days}d ${restHours}h` : `${days}d`;
  }

  /** Cộng các trạng thái thuộc một nhóm. Thiếu khoá thì tính 0, không ném lỗi. */
  sumStatuses(byStatus = {}, statuses) {
    return statuses.reduce((total, key) => total + (Number(byStatus[key]) || 0), 0);
  }

  /**
   * Toàn bộ số liệu của Support Center.
   *
   * `filters` được chuyển NGUYÊN VẸN xuống hai service con, nên khi admin lọc
   * theo khoảng ngày thì cả ba nhóm thẻ (Feedback / Contact / tổng hợp) cùng thu
   * hẹp theo một điều kiện.
   *
   * Bốn truy vấn chạy song song: hai bản tóm tắt module và hai phép đo thời gian.
   */
  async getDashboard(filters = {}, access) {
    // Quyền do CHÍNH hai service con kiểm (assertIsAdmin bên trong getSummary).
    const [feedback, contact, firstResponse, resolution] = await Promise.all([
      feedbackService.getSummary(filters, access),
      contactService.getSummary(filters, access),
      supportEventRepository.averageFirstResponseSeconds(),
      supportEventRepository.averageResolutionSeconds()
    ]);

    // --- Tổng hợp hai module ---
    const totalTickets = feedback.total + contact.total;
    const openTickets = this.sumStatuses(feedback.byStatus, OPEN_STATUSES)
      + this.sumStatuses(contact.byStatus, OPEN_STATUSES);
    const closedTickets = this.sumStatuses(feedback.byStatus, CLOSED_STATUSES)
      + this.sumStatuses(contact.byStatus, CLOSED_STATUSES);
    const spamTickets = (Number(feedback.byStatus.spam) || 0)
      + (Number(contact.byStatus.spam) || 0);

    return {
      // ----------------------------------------------------------------
      // Nhóm 1: Feedback (đúng danh sách Phần 4 yêu cầu)
      // ----------------------------------------------------------------
      feedback: {
        total: feedback.total,
        new: feedback.byStatus.new || 0,
        inProgress: feedback.byStatus.in_progress || 0,
        resolved: feedback.byStatus.resolved || 0,
        archived: feedback.byStatus.archived || 0,
        spam: feedback.byStatus.spam || 0,
        averageRating: feedback.averageRating,
        weekly: feedback.weekly,
        monthly: feedback.monthly,
        statusDistribution: feedback.statusDistribution,
        categoryDistribution: feedback.categoryDistribution
      },

      // ----------------------------------------------------------------
      // Nhóm 2: Contact
      // ----------------------------------------------------------------
      contact: {
        total: contact.total,
        new: contact.byStatus.new || 0,
        inProgress: contact.byStatus.in_progress || 0,
        awaitingReply: contact.awaitingReply,
        resolved: contact.byStatus.resolved || 0,
        archived: contact.byStatus.archived || 0,
        spam: contact.byStatus.spam || 0,
        weekly: contact.weekly,
        monthly: contact.monthly,
        statusDistribution: contact.statusDistribution,
        categoryDistribution: contact.categoryDistribution
      },

      // ----------------------------------------------------------------
      // Nhóm 3: toàn Support Center
      // ----------------------------------------------------------------
      supportCenter: {
        totalTickets,
        openTickets,
        closedTickets,
        spamTickets,
        weekly: feedback.weekly + contact.weekly,
        monthly: feedback.monthly + contact.monthly,

        // Thời gian phản hồi. `measured` cho biết con số trung bình dựa trên bao
        // nhiêu phiếu - một số trung bình rút ra từ 2 phiếu không đáng tin như
        // từ 200, và giao diện cần nói rõ điều đó thay vì chỉ hiện con số.
        averageFirstResponseSeconds: firstResponse.averageSeconds,
        averageFirstResponse: this.formatDuration(firstResponse.averageSeconds),
        firstResponseMeasured: firstResponse.measured,

        averageResolutionSeconds: resolution.averageSeconds,
        averageResolution: this.formatDuration(resolution.averageSeconds),
        resolutionMeasured: resolution.measured
      }
    };
  }

  /**
   * Tra cứu mã phiếu cho CẢ hai module từ một ô nhập duy nhất.
   *
   * Chọn module bằng TIỀN TỐ của mã ('FB-' / 'CT-') thay vì thử lần lượt hai
   * bảng: Phần 4 yêu cầu hai dãy số độc lập, nên tiền tố là thứ phân biệt chính
   * thức - dò cả hai bảng sẽ che mất việc hai dãy vô tình trùng nhau.
   */
  async lookupTicket(ticketNumber, access) {
    const code = String(ticketNumber || '').trim().toUpperCase();

    if (code.startsWith('FB-')) {
      return { module: 'feedback', ...(await feedbackService.lookupByTicket(code, access)) };
    }
    if (code.startsWith('CT-')) {
      return { module: 'contact', ...(await contactService.lookupByTicket(code, access)) };
    }

    const error = new Error(
      'Enter a valid ticket number. Feedback tickets start with FB- and contact tickets start with CT-.'
    );
    error.status = 400;
    throw error;
  }

  /** Danh sách lựa chọn dùng chung cho trang Support Center. */
  get statusLabels() { return Feedback.STATUS_LABELS; }
  get openStatuses() { return OPEN_STATUSES; }
  get closedStatuses() { return CLOSED_STATUSES; }
  get feedbackCategories() { return Feedback.CATEGORIES; }
  get contactCategories() { return Contact.CATEGORIES; }
}

module.exports = new SupportCenterService();
