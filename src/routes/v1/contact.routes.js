// src/routes/v1/contact.routes.js
// API JSON của module Contact (Sprint 7, Phần 3).
// Route cho các TRANG nằm ở routes/support.routes.js, profile.routes.js và
// admin.routes.js.
const express = require('express');
const contactController = require('../../controllers/contact.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachContactAccess } = require('../../middlewares/contactAccess.middleware');
const {
  listContacts,
  createContact,
  changeStatus,
  replyContact,
  saveNote,
  bulkAction,
  contactIdParam,
  handleValidation
} = require('../../validators/contact.validator');

const router = express.Router();

// Mọi route đều cần biết người gọi là ai. attachContactAccess KHÔNG chặn khách -
// khách là người gửi hợp lệ ở module này.
router.use(attachContactAccess);

// --- Công khai ---
// Thử thách chống spam. Khách phải lấy được nó trước khi gửi.
router.get('/captcha', contactController.getCaptcha);

// Gửi yêu cầu. KHÔNG có requireAuthApi: khách được phép gửi.
// Chống spam do service kiểm (bẫy mật + thử thách + hạn mức theo IP).
router.post('/', createContact, handleValidation, contactController.create);

// --- Yêu cầu của chính người dùng ---
// Các route TĨNH phải đứng TRƯỚC mọi route động để không bị '/:id' nuốt mất
// (cùng bài học với '/list' của module Contest).
router.get('/mine', requireAuthApi, listContacts, handleValidation, contactController.getMine);

// --- Quản trị ---
// '/admin/summary' phải đứng TRƯỚC '/admin'. Quyền do service kiểm tra
// (assertIsAdmin); requireAuthApi chỉ chặn người chưa đăng nhập - cùng khuôn với
// Contest / Announcement / Feedback.
router.get('/admin/summary', requireAuthApi, listContacts, handleValidation,
  contactController.getSummary);
router.get('/admin', requireAuthApi, listContacts, handleValidation,
  contactController.getAllForAdmin);

// Thao tác hàng loạt: đứng trước '/:id' vì 'bulk' là đoạn tĩnh.
router.post('/bulk', requireAuthApi, bulkAction, handleValidation, contactController.bulkAction);

// --- Thao tác trên một yêu cầu ---
// Người gửi tự rút lại (service kiểm cửa sổ 24 giờ và quyền sở hữu).
router.patch('/:id/withdraw', requireAuthApi, contactIdParam, handleValidation,
  contactController.withdraw);

// Lịch sử phiếu (Sprint 7, Phần 4). KHÔNG chỉ dành cho admin: người gửi đọc
// được lịch sử phiếu của CHÍNH MÌNH, và service quyết định có kèm ghi chú nội bộ
// hay không. Phải đứng TRƯỚC '/:id' vì '/history' là đoạn tĩnh phía sau tham số.
router.get('/:id/history', requireAuthApi, contactIdParam, handleValidation,
  contactController.getHistory);

// Chỉ admin - service chặn.
// 'trash' là đoạn TĨNH nên phải đứng trước '/:id', nếu không nó bị bắt như một id.
router.get('/trash', requireAuthApi, contactController.getTrash);

router.get('/:id', requireAuthApi, contactIdParam, handleValidation, contactController.getById);
router.patch('/:id/status', requireAuthApi, contactIdParam, changeStatus, handleValidation,
  contactController.changeStatus);
router.post('/:id/reply', requireAuthApi, contactIdParam, replyContact, handleValidation,
  contactController.reply);
router.put('/:id/note', requireAuthApi, contactIdParam, saveNote, handleValidation,
  contactController.saveNote);
router.delete('/:id', requireAuthApi, contactIdParam, handleValidation, contactController.remove);

// --- Vòng đời (Epic 1, Sprint B Phần 3.4) ---
// KHÔNG có route purge: phiếu hỗ trợ không bao giờ bị xoá vĩnh viễn, nên đường
// đi tới đó không tồn tại ngay từ tầng route.
router.patch('/:id/restore', requireAuthApi, contactIdParam, handleValidation, contactController.restore);
router.get('/:id/lifecycle', requireAuthApi, contactIdParam, handleValidation,
  contactController.getLifecycleTimeline);

module.exports = router;
