'use strict';
const { TEMPLATES } = require('./deleteStrategy');

/**
 * LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 2) - HỢP ĐỒNG, chưa có bản cài đặt nào.
 *
 * Sprint A Quyết định 3 chốt: engine KHÔNG BAO GIỜ biết quy tắc nghiệp vụ. Nó
 * chỉ chuyển trạng thái và phát sự kiện. Mọi câu hỏi kiểu "cuộc thi này đang
 * diễn ra, có được xoá không?" hay "gói này còn người đăng ký, có được lưu trữ
 * không?" đều thuộc về adapter của module.
 *
 * PHẦN 2 CHỈ DỰNG LỚP CƠ SỞ. Không adapter thật nào được tạo và không module
 * nào được nối - đó là việc của Phần 3.
 *
 *      Adapter.beforeDelete()        <- quy tắc nghiệp vụ, có quyền PHỦ QUYẾT
 *              |
 *      Lifecycle Engine              <- chỉ chuyển trạng thái
 *              |
 *      Lifecycle Event               <- Epic 2..6 đọc từ đây
 *
 * KHOÁ VÒNG ĐỜI (Sprint A Quyết định 7) KHÔNG phải một cơ chế riêng: một khoá
 * CHÍNH LÀ một Decision{allow:false, reason}. Dựng thêm một tầng "lock" nữa sẽ
 * là chỗ thứ hai có quyền chặn, và khi đó không ai trả lời được câu "vì sao mục
 * này không xoá được".
 */

/**
 * Kết quả một lần thẩm định của adapter.
 *
 * `reason` là chuỗi HIỂN THỊ CHO NGƯỜI DÙNG nên phải viết bằng tiếng Anh, đủ
 * nghĩa để hiện thẳng lên giao diện - đúng cách membershipPlan.service đang trả
 * lời "Cannot archive ... N member(s) still hold this plan."
 * `code` là mã máy đọc, dành cho nhật ký và cho Epic 6 (Monitoring) đếm.
 */
class LifecycleDecision {
  constructor(allow, reason = null, code = null) {
    this.allow = allow === true;
    this.reason = reason || null;
    this.code = code || null;
    Object.freeze(this);
  }

  static allow() {
    return new LifecycleDecision(true);
  }

  static deny(reason, code = 'business_rule') {
    return new LifecycleDecision(false, reason, code);
  }
}

/**
 * Lớp cơ sở của mọi adapter.
 *
 * MẶC ĐỊNH LÀ CHO PHÉP: một module không cài đặt hook nào thì không có quy tắc
 * nào - đó là trạng thái đúng cho phần lớn module đơn giản. Quy tắc phải được
 * VIẾT RA mới có hiệu lực, chứ không phải thừa kế im lặng từ đâu đó.
 *
 * Ngược lại, `applyState` mặc định là NÉM LỖI: một adapter không nói được cách
 * ghi trạng thái vào bảng của mình thì không được phép chạy nửa vời rồi phát ra
 * một sự kiện nói dối rằng trạng thái đã đổi.
 */
class LifecycleAdapter {
  /**
   * @param {string} entityType  tên module trong lifecycle_events (vd. 'recipe')
   * @param {object} options
   */
  constructor(entityType, { strategy = null, supportedStates = null } = {}) {
    if (!entityType) throw new Error('LifecycleAdapter requires an entityType.');

    this.entityType = entityType;
    this.strategy = strategy || TEMPLATES.NEVER;
    // Tập trạng thái module này thực sự dùng. NULL = mọi trạng thái của trục.
    this.supportedStates = supportedStates || null;
  }

  // ------------------------------------------------------------------
  // 1. ĐỌC THỰC THỂ
  // ------------------------------------------------------------------

  /**
   * Nạp thực thể theo id. Trả về NULL khi không có.
   * Adapter tự chọn repository của module mình - engine không biết bảng nào.
   */
  async load(_id) {
    throw new Error(`${this.entityType}: load() is not implemented.`);
  }

  /** Trạng thái hiện tại của thực thể, trên cả hai trục. */
  // eslint-disable-next-line class-methods-use-this
  readStates(entity) {
    if (!entity) return { publicationState: null, lifecycleState: null };
    return {
      publicationState: entity.publication_state || null,
      lifecycleState: entity.lifecycle_state || null
    };
  }

  /**
   * Ghi trạng thái mới vào bảng của module.
   *
   * `options.transaction` do engine truyền vào và BẮT BUỘC phải dùng: lần ghi
   * trạng thái và dòng sự kiện phải cùng đứng cùng ngã, nếu không hai nguồn sự
   * thật sẽ lệch nhau ngay lần đầu có lỗi (Sprint A R10).
   */
  async applyState(_entity, _patch, _context, _options = {}) {
    throw new Error(`${this.entityType}: applyState() is not implemented.`);
  }

  // ------------------------------------------------------------------
  // 2. HOOK THẨM ĐỊNH - nơi DUY NHẤT quy tắc nghiệp vụ được phép sống
  //
  //    Trả về LifecycleDecision. Mặc định cho phép.
  // ------------------------------------------------------------------

  // eslint-disable-next-line class-methods-use-this
  async beforeArchive(_entity, _context) { return LifecycleDecision.allow(); }

  // eslint-disable-next-line class-methods-use-this
  async beforeDelete(_entity, _context) { return LifecycleDecision.allow(); }

  // eslint-disable-next-line class-methods-use-this
  async beforeRestore(_entity, _context) { return LifecycleDecision.allow(); }

  /**
   * Chặng KHÔNG THỂ HOÀN TÁC. Sprint A Quyết định 11: purge là xoá thật khỏi cơ
   * sở dữ liệu.
   *
   * Với Feedback / Contact / FAQ Question, adapter phải TỪ CHỐI CỨNG ở đây -
   * không phải bằng một cờ trong Control Center. Ba module đó đọc cả dòng đã xoá
   * mềm để không bao giờ cấp lại một mã phiếu; một lần đổi cài đặt không được
   * phép phá bất biến đó (Sprint A Quyết định 12).
   */
  // eslint-disable-next-line class-methods-use-this
  async beforePurge(_entity, _context) { return LifecycleDecision.allow(); }

  // ------------------------------------------------------------------
  // 3. HOOK HẬU KIỂM - hiệu ứng phụ, KHÔNG có quyền phủ quyết
  //
  //    Chạy TRONG cùng giao dịch với lần ghi trạng thái, trừ afterPurge.
  // ------------------------------------------------------------------

  async afterArchive(_entity, _context, _options = {}) {}

  async afterDelete(_entity, _context, _options = {}) {}

  async afterRestore(_entity, _context, _options = {}) {}

  /**
   * Chạy SAU khi giao dịch đã cam kết và nhận một BẢN CHỤP, không phải thực thể
   * sống: tới lúc này hàng đã không còn trong cơ sở dữ liệu nữa.
   */
  async afterPurge(_snapshot, _context) {}

  // ------------------------------------------------------------------
  // 4. TRA CỨU HOOK
  // ------------------------------------------------------------------

  /**
   * Ánh xạ trạng thái đích -> cặp hook. Khai báo thành dữ liệu để engine không
   * phải chứa một chuỗi if/else về ý nghĩa của từng trạng thái.
   */
  static hooksFor(targetLifecycleState) {
    const MAP = {
      archived: { before: 'beforeArchive', after: 'afterArchive' },
      delete_requested: { before: 'beforeDelete', after: null },
      delete_approved: { before: 'beforeDelete', after: null },
      trash: { before: 'beforeDelete', after: 'afterDelete' },
      purged: { before: 'beforePurge', after: 'afterPurge' },
      active: { before: 'beforeRestore', after: 'afterRestore' }
    };
    return MAP[targetLifecycleState] || { before: null, after: null };
  }
}

module.exports = { LifecycleAdapter, LifecycleDecision };
