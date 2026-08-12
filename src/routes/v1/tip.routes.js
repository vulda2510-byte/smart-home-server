// src/routes/v1/tip.routes.js
const express = require('express');
const tipController = require('../../controllers/tip.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachTipAccess } = require('../../middlewares/tipAccess.middleware');
const { uploadTipImageSingle } = require('../../middlewares/upload.middleware');
const {
  createTip,
  updateTip,
  listTips,
  tipIdParam,
  handleValidation
} = require('../../validators/tip.validator');

const router = express.Router();

// Mọi route trong module này đều cần biết người gọi được làm gì.
// attachTipAccess KHÔNG chặn khách - nó chỉ tính quyền để service lọc dữ liệu.
router.use(attachTipAccess);

// --- Ghi dữ liệu (bắt buộc đăng nhập) ---
// Đặt trước '/:id' để không bị route động nuốt mất.
router.post('/', requireAuthApi, createTip, handleValidation, tipController.create);

// Tải ảnh cho tip. Dùng lại upload.middleware có sẵn (multer -> public/uploads);
// quyền tải ảnh do controller kiểm tra bằng chính assertCanAuthor của service.
router.post('/image', requireAuthApi, uploadTipImageSingle, tipController.uploadImage);

// --- Đọc dữ liệu công khai (đã lọc theo quyền ở service) ---
router.get('/', listTips, handleValidation, tipController.getAll);

// Các route tĩnh phải đứng TRƯỚC '/:id' để không bị route động khớp trước.
router.get('/categories', tipController.getCategories);
// Danh sách đầy đủ cho Tip Management (service tự chặn nếu không phải admin).
router.get('/admin', requireAuthApi, listTips, handleValidation, tipController.getAllForAdmin);

// Thùng rác: 'trash' là đoạn TĨNH nên cũng phải đứng trước '/:id', nếu không nó
// sẽ bị bắt như một id (Epic 1, Sprint B Phần 3.2).
router.get('/trash', requireAuthApi, tipController.getTrash);

// '/slug/:slug' PHẢI đứng trước '/:id', nếu không '/:id' sẽ khớp trước với
// id = 'slug' và route tra cứu theo slug không bao giờ chạy.
router.get('/slug/:slug', tipController.getBySlug);
router.get('/:id', tipIdParam, handleValidation, tipController.getById);

// --- Sửa / xoá: service kiểm tra quyền sở hữu (chủ bài hoặc admin) ---
router.put('/:id', requireAuthApi, tipIdParam, updateTip, handleValidation, tipController.update);
router.delete('/:id', requireAuthApi, tipIdParam, handleValidation, tipController.delete);

// --- Vòng đời (Epic 1, Sprint B Phần 3.2) ---
// Khác số đoạn với '/:id' nên không che nhau.
router.patch('/:id/restore', requireAuthApi, tipIdParam, handleValidation,
  tipController.restore);
router.delete('/:id/purge', requireAuthApi, tipIdParam, handleValidation,
  tipController.purge);
// '/:id/lifecycle' là tên chính thức (Epic 1, Sprint C Phần 2, Nhiệm vụ 6);
// '/:id/timeline' giữ làm bí danh cũ, cùng một handler.
router.get('/:id/lifecycle', requireAuthApi, tipIdParam, handleValidation,
  tipController.getTimeline);
router.get('/:id/timeline', requireAuthApi, tipIdParam, handleValidation,
  tipController.getTimeline);

module.exports = router;
