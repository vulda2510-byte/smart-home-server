'use strict';
/**
 * ĐƯỜNG DẪN ẢNH TẤT ĐỊNH cho dữ liệu demo.
 *
 * Đây là NGUỒN DUY NHẤT sinh ra đường dẫn ảnh. Cả seeder (ghi vào CSDL) lẫn
 * bộ sinh manifest (docs/demo-image-manifest.txt) đều gọi các hàm ở đây, nên
 * hai bên không thể lệch nhau: mỗi đường dẫn trong CSDL chắc chắn có đúng một
 * dòng trong manifest và ngược lại.
 *
 * QUY ƯỚC ĐƯỜNG DẪN (đã kiểm chứng, không tự đặt ra):
 *   - src/app.js dòng 37: express.static(path.join(__dirname, '../public'))
 *     -> thư mục `public/` được phục vụ ở GỐC, nên '/images/recipes/x.jpg'
 *     tương ứng tệp 'public/images/recipes/x.jpg'. Ứng dụng KHÔNG mong đợi
 *     tiền tố '/public/'.
 *   - Ảnh biên tập sẵn có đã dùng '/images/recipes/...' và
 *     '/images/contests/...'. Ở đây chỉ mở rộng đúng quy ước đó sang hai thư
 *     mục mới '/images/tips/' và '/images/users/'.
 *   - '/uploads/...' là quy ước KHÁC: đó là tệp do người dùng tải lên lúc chạy
 *     (multer sinh tên). Không dùng cho ảnh biên tập, và không đụng tới.
 *
 * QUY TẮC ĐẶT TÊN: chữ thường, kebab-case, chỉ ASCII, đuôi .jpg.
 */

/**
 * Chuẩn hoá về ASCII kebab-case.
 * Bỏ dấu tiếng Việt trước (NFD tách dấu ra khỏi chữ cái rồi xoá dấu), vì tên
 * tệp bắt buộc chỉ chứa ASCII.
 */
function toKebab(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')   // xoá dấu thanh/dấu mũ
    .replace(/[đĐ]/g, 'd')             // 'đ' không phân tách được bằng NFD
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const DIRS = {
  recipes: '/images/recipes',
  tips: '/images/tips',
  contests: '/images/contests',
  users: '/images/users'
};

// Slug của recipe/tip/contest đã là kebab-case ASCII và DUY NHẤT ở tầng CSDL
// (UNIQUE trên cột slug), nên dùng thẳng slug là đủ đảm bảo tên tệp không trùng
// trong cùng một thư mục.
const recipeImage = slug => `${DIRS.recipes}/${toKebab(slug)}.jpg`;
const tipImage = slug => `${DIRS.tips}/${toKebab(slug)}.jpg`;
const contestImage = slug => `${DIRS.contests}/${toKebab(slug)}.jpg`;

/**
 * Ảnh đại diện đặt theo TÊN THẬT của người dùng ('Olivia Hart' ->
 * 'olivia-hart.jpg'), đúng như đề bài yêu cầu, chứ không dùng user1.jpg hay id.
 * Truyền `fallback` (username) cho trường hợp hồ sơ chưa có họ tên.
 */
function avatarImage(firstName, lastName, fallback) {
  const full = [firstName, lastName].filter(Boolean).join(' ').trim();
  const base = toKebab(full || fallback || '');
  return `${DIRS.users}/${base}.jpg`;
}

module.exports = { toKebab, recipeImage, tipImage, contestImage, avatarImage, DIRS };
