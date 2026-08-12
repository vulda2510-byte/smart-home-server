'use strict';
const { CONTRACT_VERSION, freezeDeep } = require('./contract');

/**
 * HỢP ĐỒNG KẾT QUẢ HÀNG LOẠT (Epic 1, Sprint C Phần 2.5, Nhiệm vụ 7).
 *
 *      batchId -> processed -> succeeded -> failed -> skipped -> errors -> results
 *
 * Sprint này KHÔNG cài đặt hành động nào - chỉ đóng băng hình dạng phản hồi.
 *
 * VÌ SAO ĐÓNG BĂNG TRƯỚC KHI CÓ HÀNH ĐỘNG:
 * Sprint C Phần 1 đã đếm được sáu module tự viết vòng lặp hàng loạt riêng, mỗi
 * nơi gom lỗi một kiểu. Khi Bulk Restore ra đời, nếu chưa có khuôn thì nó sẽ trở
 * thành kiểu thứ bảy. Chốt khuôn lúc chưa có người tiêu thụ là lần duy nhất việc
 * này còn miễn phí.
 *
 * BA ĐIỀU KHUÔN NÀY BẮT BUỘC:
 *
 *   1. THÀNH CÔNG MỘT PHẦN là kết quả hợp lệ, không phải lỗi. Một mục bị adapter
 *      từ chối (cuộc thi đang chạy, bài đã đoạt giải) KHÔNG kéo đổ cả lô - từ
 *      chối là quyết định nghiệp vụ đúng đắn.
 *   2. `skipped` KHÁC `failed`. Bỏ qua là chưa từng thử (trùng lặp trong danh
 *      sách gửi lên, mục ngoài phạm vi quyền); thất bại là đã thử và bị từ chối.
 *      Gộp hai thứ vào một con số sẽ khiến người dùng đi tìm một lỗi không tồn tại.
 *   3. `results` liệt kê ĐỦ mọi mục theo đúng thứ tự gửi lên, kể cả mục thành
 *      công. Chỉ trả về phần hỏng thì giao diện không thể đối chiếu lại danh sách
 *      nó vừa gửi.
 */

const OUTCOMES = Object.freeze({
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
  SKIPPED: 'skipped'
});

/**
 * Một dòng kết quả. Luôn đủ trường; phần không dùng tới là null.
 *
 * Sprint C Phần 5 thêm `previousState` (chỉ THÊM trường, không đổi tên và không
 * bỏ trường nào, nên CONTRACT_VERSION giữ nguyên - đúng quy ước ở contract.js).
 * Có nó thì một dòng kết quả tự kể được câu chuyện đầy đủ: "trash -> active"
 * với mục thành công, và "vẫn đang ở active" với mục bị từ chối - người đọc
 * không phải mở thêm timeline mới hiểu vì sao lô có mục hỏng.
 */
function buildItemResult({
  entityType,
  entityId,
  outcome,
  message = null,
  code = null,
  status = null,
  previousState = null,
  lifecycleState = null
}) {
  return {
    entityType,
    entityId,
    outcome,
    ok: outcome === OUTCOMES.SUCCEEDED,
    previousState,
    lifecycleState,
    status,
    code,
    message
  };
}

/**
 * @param {Array} params.results  đã dựng bằng buildItemResult, ĐÚNG thứ tự gửi lên
 */
function buildBulkResultDto({
  batchId = null,
  correlationId = null,
  action,
  results = []
}) {
  const succeeded = results.filter(r => r.outcome === OUTCOMES.SUCCEEDED);
  const failed = results.filter(r => r.outcome === OUTCOMES.FAILED);
  const skipped = results.filter(r => r.outcome === OUTCOMES.SKIPPED);

  return freezeDeep({
    contractVersion: CONTRACT_VERSION,

    batchId,
    correlationId,
    action,

    processed: results.length,
    succeeded: succeeded.length,
    failed: failed.length,
    skipped: skipped.length,

    // Danh sách lỗi tách riêng để giao diện dựng phần thông báo mà không phải
    // lọc lại `results`. Cùng dữ liệu, hai lối đọc.
    errors: failed.map(r => ({
      entityType: r.entityType,
      entityId: r.entityId,
      status: r.status,
      code: r.code,
      message: r.message
    })),

    results
  });
}

/** Lô rỗng - vẫn ĐỦ trường, không rút gọn. */
function emptyBulkResult(action, batchId = null) {
  return buildBulkResultDto({ batchId, action, results: [] });
}

module.exports = { buildBulkResultDto, buildItemResult, emptyBulkResult, OUTCOMES };
