// src/routes/v1/feedback.routes.js
// API JSON của module Feedback (Sprint 7, Phần 2).
// Route cho các TRANG nằm ở routes/support.routes.js, profile.routes.js và
// admin.routes.js.
const express = require('express');
const feedbackController = require('../../controllers/feedback.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachFeedbackAccess } = require('../../middlewares/feedbackAccess.middleware');
const {
  listFeedback,
  createFeedback,
  changeStatus,
  replyFeedback,
  saveNote,
  bulkAction,
  feedbackIdParam,
  handleValidation
} = require('../../validators/feedback.validator');

const router = express.Router();

// Mọi route đều cần biết người gọi là ai. attachFeedbackAccess KHÔNG chặn
// khách - khách là người gửi hợp lệ ở module này.
router.use(attachFeedbackAccess);

// --- Công khai ---
// Thử thách chống spam. Khách phải lấy được nó trước khi gửi.
router.get('/captcha', feedbackController.getCaptcha);

// Gửi góp ý. KHÔNG có requireAuthApi: khách được phép gửi.
// Chống spam do service kiểm (bẫy mật + thử thách + hạn mức theo IP).
router.post('/', createFeedback, handleValidation, feedbackController.create);

// --- Góp ý của chính người dùng ---
// Các route TĨNH phải đứng TRƯỚC mọi route động để không bị '/:id' nuốt mất
// (cùng bài học với '/list' của module Contest).
router.get('/mine', requireAuthApi, listFeedback, handleValidation, feedbackController.getMine);

// --- Quản trị ---
// '/admin/summary' phải đứng TRƯỚC '/admin'. Quyền do service kiểm tra
// (assertIsAdmin); requireAuthApi chỉ chặn người chưa đăng nhập - cùng khuôn
// với Contest / Announcement / Hall of Fame.
router.get('/admin/summary', requireAuthApi, listFeedback, handleValidation,
  feedbackController.getSummary);
router.get('/admin', requireAuthApi, listFeedback, handleValidation,
  feedbackController.getAllForAdmin);

// Thao tác hàng loạt: đứng trước '/:id' vì 'bulk' là đoạn tĩnh.
router.post('/bulk', requireAuthApi, bulkAction, handleValidation, feedbackController.bulkAction);

// --- Thao tác trên một góp ý ---
// Người gửi tự rút lại (service kiểm cửa sổ 24 giờ và quyền sở hữu).
router.patch('/:id/withdraw', requireAuthApi, feedbackIdParam, handleValidation,
  feedbackController.withdraw);

// Lịch sử phiếu (Sprint 7, Phần 4). KHÔNG chỉ dành cho admin: người gửi đọc
// được lịch sử góp ý của CHÍNH MÌNH, và service quyết định có kèm ghi chú nội bộ
// hay không. Phải đứng TRƯỚC '/:id' vì '/history' là đoạn tĩnh phía sau tham số.
router.get('/:id/history', requireAuthApi, feedbackIdParam, handleValidation,
  feedbackController.getHistory);

// Chỉ admin - service chặn.
// 'trash' là đoạn TĨNH nên phải đứng trước '/:id', nếu không nó bị bắt như một id.
router.get('/trash', requireAuthApi, feedbackController.getTrash);

router.get('/:id', requireAuthApi, feedbackIdParam, handleValidation, feedbackController.getById);
router.patch('/:id/status', requireAuthApi, feedbackIdParam, changeStatus, handleValidation,
  feedbackController.changeStatus);
router.post('/:id/reply', requireAuthApi, feedbackIdParam, replyFeedback, handleValidation,
  feedbackController.reply);
router.put('/:id/note', requireAuthApi, feedbackIdParam, saveNote, handleValidation,
  feedbackController.saveNote);
router.delete('/:id', requireAuthApi, feedbackIdParam, handleValidation, feedbackController.remove);

// --- Vòng đời (Epic 1, Sprint B Phần 3.4) ---
// KHÔNG có route purge: phiếu hỗ trợ không bao giờ bị xoá vĩnh viễn, nên đường
// đi tới đó không tồn tại ngay từ tầng route.
router.patch('/:id/restore', requireAuthApi, feedbackIdParam, handleValidation, feedbackController.restore);
router.get('/:id/lifecycle', requireAuthApi, feedbackIdParam, handleValidation,
  feedbackController.getLifecycleTimeline);

module.exports = router;
