'use strict';

/**
 * Epic 1, Sprint G Phần 3 - đóng lỗ rò dữ liệu vòng đời.
 *
 * `lifecycle_state` và `purge_after` là cột NỘI BỘ trên các model có
 * `paranoid: true` (Recipe, Tip, Contest, ContestSubmission...). Một vài trang
 * render (form Sửa, trang Chi tiết) gọi thẳng `model.toJSON()` rồi đưa nguyên
 * kết quả vào EJS - việc này vô tình kèm theo hai cột trên, dù KHÔNG trang nào
 * trong số đó chủ định dùng chúng và KHÔNG DTO nào từng khai báo chúng.
 *
 * Vì các hàm `findByIdForViewer`/`getOwnedX` phía sau đều dùng scope mặc định
 * của Sequelize (loại các dòng đã xoá mềm), giá trị rò ra LUÔN LÀ 'active' -
 * không mang thông tin thật, chỉ là rác nội bộ lọt ra ngoài. Xem báo cáo Sprint
 * G Phần 3, mục 13 để biết vì sao chọn cách gỡ bỏ thay vì biến nó thành hợp
 * đồng chính thức: trang không bao giờ render được một dòng đã vào Trash, nên
 * không có nhu cầu hiển thị thật nào cho hai trường này ở đây.
 *
 * Hàm này KHÔNG đụng tới model, repository hay Lifecycle Engine - chỉ cắt hai
 * trường khỏi một object THƯỜNG (kết quả của .toJSON()) ngay trước khi nó rời
 * khỏi controller.
 */
function stripInternalLifecycleFields(plainObject) {
  if (!plainObject || typeof plainObject !== 'object') return plainObject;
  const { lifecycle_state, purge_after, ...rest } = plainObject;
  return rest;
}

module.exports = { stripInternalLifecycleFields };
