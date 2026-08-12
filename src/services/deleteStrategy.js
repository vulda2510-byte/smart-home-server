'use strict';

/**
 * DELETE STRATEGY (Epic 1, Sprint B Phần 2) - CẤU HÌNH, không phải hành vi.
 *
 * Một chiến lược mô tả module được phép đi qua những chặng nào của quy trình
 * xoá dùng chung. Sprint B Phần 1 đã chốt bốn nhóm, và bốn nhóm đó chỉ khác
 * nhau ở đúng mấy cờ dưới đây - KHÔNG phải bốn quy trình khác nhau:
 *
 *   Nhóm A  Simple Delete    Rules, FAQ            -> bỏ qua đếm ngược và duyệt
 *   Nhóm B  Delete Request   Recipes, Tips, ...    -> có hoàn tác, không cần duyệt
 *   Nhóm C  Admin Approval   Contests, Announcements -> bắt buộc duyệt
 *   Nhóm D  Never Delete     Support Events, ...   -> không có lối xoá nào
 *
 * Ở ĐÂY KHÔNG CÓ GIÁ TRỊ CỦA MODULE NÀO. Phần 2 chỉ dựng nền; việc gán module
 * vào nhóm là của Phần 3, khi từng adapter ra đời. Bốn hằng số dưới đây là
 * KHUÔN MẪU, không phải bảng đăng ký.
 *
 * VÌ SAO KHÔNG ĐỌC CONTROL CENTER Ở ĐÂY: Phần 2 bị cấm tạo cài đặt. Khi Phần 3
 * cần, giá trị từ Control Center sẽ được nạp vào chiến lược lúc dựng - chiến
 * lược vẫn chỉ là dữ liệu, không tự đi đọc cấu hình.
 */

/** Cờ mặc định: an toàn nhất có thể - không cho gì cho tới khi được bật rõ ràng. */
const DEFAULTS = Object.freeze({
  // Người sở hữu được hoàn tác trong cửa sổ đếm ngược?
  allowUndo: false,
  // Khôi phục được từ Trash?
  allowRestore: false,
  // Có đi qua Trash không? false = dừng ở Archived (ví dụ Membership Plan).
  allowTrash: false,
  // Có được xoá thật khỏi cơ sở dữ liệu không?
  // Mặc định FALSE, và với nhóm hỗ trợ thì đây là điều KHÔNG BAO GIỜ được bật:
  // Feedback / Contact / FAQ Question đọc cả dòng đã xoá mềm để không bao giờ
  // cấp lại một mã phiếu - purge sẽ phá đúng bất biến đó (Sprint A Quyết định 12).
  allowPurge: false,
  // Bắt buộc quản trị viên duyệt trước khi vào Trash? (nhóm C)
  requireApproval: false,
  // Bắt buộc nhập lý do khi yêu cầu xoá?
  requireReason: false,
  // Cho phép thao tác hàng loạt?
  allowBulk: false,
  // Cho phép tự động hoá tác động (hết hạn đếm ngược, dọn Trash)?
  allowAutomation: false
});

const FLAGS = Object.freeze(Object.keys(DEFAULTS));

class DeleteStrategy {
  /**
   * @param {string} name   tên nhóm, chỉ để đọc nhật ký cho dễ
   * @param {object} flags  ghi đè lên DEFAULTS
   */
  constructor(name, flags = {}) {
    this.name = name;

    // Chỉ nhận đúng những cờ đã khai báo. Một cờ viết sai chính tả sẽ im lặng
    // trở thành "không cho phép" nếu bỏ qua - và một quyền bị tắt nhầm khó phát
    // hiện hơn nhiều so với một lỗi lúc khởi động.
    Object.keys(flags).forEach((key) => {
      if (!FLAGS.includes(key)) {
        throw new Error(`Unknown delete strategy flag: ${key}`);
      }
    });

    FLAGS.forEach((key) => {
      this[key] = flags[key] === undefined ? DEFAULTS[key] : flags[key] === true;
    });

    Object.freeze(this);
  }

  /** Chiến lược này có cho phép chặng đang xét không. */
  allows(flag) {
    if (!FLAGS.includes(flag)) throw new Error(`Unknown delete strategy flag: ${flag}`);
    return this[flag] === true;
  }

  toJSON() {
    const out = { name: this.name };
    FLAGS.forEach((key) => { out[key] = this[key]; });
    return out;
  }
}

/**
 * Bốn khuôn mẫu tương ứng bốn nhóm của Sprint B Phần 1.
 *
 * Phần 3 sẽ dựng chiến lược của từng module TỪ những khuôn này (và ghi đè vài
 * cờ khi cần), chứ không viết lại tám cờ ở mỗi adapter.
 */
const TEMPLATES = Object.freeze({
  // Nhóm A: quản trị viên tự xoá nội dung tham chiếu. Không đếm ngược - lưới an
  // toàn là Trash + khôi phục, không phải một khoảng chờ.
  SIMPLE: new DeleteStrategy('simple', {
    allowRestore: true,
    allowTrash: true,
    allowPurge: true,
    allowBulk: true,
    allowAutomation: true
  }),

  // Nhóm B: nội dung của người dùng. Có cửa sổ hoàn tác.
  REQUEST: new DeleteStrategy('request', {
    allowUndo: true,
    allowRestore: true,
    allowTrash: true,
    allowPurge: true,
    allowBulk: true,
    allowAutomation: true
  }),

  // Nhóm C: xoá ảnh hưởng tới NGƯỜI KHÁC -> phải có người duyệt.
  APPROVAL: new DeleteStrategy('approval', {
    allowUndo: true,
    allowRestore: true,
    allowTrash: true,
    allowPurge: true,
    requireApproval: true,
    requireReason: true,
    allowBulk: true,
    allowAutomation: true
  }),

  // Nhóm D: bản ghi bất biến. Mọi cờ đều tắt - không có lối xoá nào tồn tại.
  NEVER: new DeleteStrategy('never', {})
});

module.exports = { DeleteStrategy, TEMPLATES, DEFAULTS, FLAGS };
