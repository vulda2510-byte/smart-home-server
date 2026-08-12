// src/routes/v1/faq.routes.js
// API JSON của FAQ Center (Sprint 8, Phần 2).
// Route cho các TRANG nằm ở routes/faq.routes.js, profile.routes.js và
// admin.routes.js.
//
// MỘT file cho cả FAQ công khai lẫn Question Queue: chúng là hai mặt của cùng
// một module, và tách đôi sẽ khiến thứ tự route giữa '/questions/...' và '/:id'
// nằm ở hai nơi - đúng loại lỗi khó thấy nhất.
const express = require('express');
const faqController = require('../../controllers/faq.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachFaqAccess } = require('../../middlewares/faqAccess.middleware');
const {
  publicFaqFilters,
  voteHelpful,
  createQuestion,
  listOwnQuestions,
  listFaqs,
  createFaq,
  updateFaq,
  changeFaqStatus,
  faqBulkAction,
  listQuestions,
  changeQuestionStatus,
  saveQuestionNote,
  mergeQuestions,
  convertQuestion,
  questionBulkAction,
  updateSettings,
  idParam,
  handleValidation
} = require('../../validators/faq.validator');

const router = express.Router();

// Mọi route đều cần biết người gọi là ai. attachFaqAccess KHÔNG chặn khách -
// FAQ là nội dung công khai và khách cũng được hỏi lẫn bầu Helpful.
router.use(attachFaqAccess);

/**
 * THỨ TỰ QUAN TRỌNG.
 *
 * Mọi đoạn TĨNH ('questions', 'admin', 'settings', 'bulk') phải đứng TRƯỚC
 * '/:id', nếu không '/:id' sẽ nuốt chúng và '/questions/mine' sẽ được hiểu là
 * "mục FAQ có id = questions". Cùng bài học với '/list' của module Contest.
 */

// ==================================================================
// A. QUESTION QUEUE - đặt TRƯỚC mọi route '/:id' của FAQ
// ==================================================================

router.get('/questions/captcha', faqController.getCaptcha);

// Gửi câu hỏi. KHÔNG có requireAuthApi: khách được phép hỏi.
// Chống spam do service kiểm (bẫy mật + thử thách + hạn mức theo IP).
router.post('/questions', createQuestion, handleValidation, faqController.createQuestion);

// Câu hỏi của chính người dùng.
router.get('/questions/mine', requireAuthApi, listOwnQuestions, handleValidation,
  faqController.getMyQuestions);

// --- Quản trị hàng chờ. Quyền do service kiểm (assertIsAdmin). ---
router.get('/questions/top-asked', requireAuthApi, faqController.getTopAsked);
router.get('/questions/need-review', requireAuthApi, faqController.getNeedingReview);
router.get('/questions/admin', requireAuthApi, listQuestions, handleValidation,
  faqController.getQuestionsForAdmin);
router.post('/questions/bulk', requireAuthApi, questionBulkAction, handleValidation,
  faqController.questionBulkAction);
router.get('/questions/admin/:id', requireAuthApi, idParam, handleValidation,
  faqController.getQuestionForAdmin);

// Thùng rác: 'trash' là đoạn TĨNH nên phải đứng trước '/questions/:id/...'
// (Epic 1, Sprint B Phần 3.4). KHÔNG có route purge - câu hỏi không bao giờ bị
// xoá vĩnh viễn.
router.get('/questions/trash', requireAuthApi, faqController.getQuestionTrash);

// Người gửi tự rút lại (service kiểm cửa sổ 24 giờ và quyền sở hữu).
router.patch('/questions/:id/withdraw', requireAuthApi, idParam, handleValidation,
  faqController.withdrawQuestion);

router.patch('/questions/:id/status', requireAuthApi, idParam, changeQuestionStatus,
  handleValidation, faqController.changeQuestionStatus);
router.put('/questions/:id/note', requireAuthApi, idParam, saveQuestionNote, handleValidation,
  faqController.saveQuestionNote);
router.post('/questions/:id/merge', requireAuthApi, idParam, mergeQuestions, handleValidation,
  faqController.mergeQuestion);
router.post('/questions/:id/convert', requireAuthApi, idParam, convertQuestion, handleValidation,
  faqController.convertQuestion);
router.delete('/questions/:id', requireAuthApi, idParam, handleValidation,
  faqController.removeQuestion);
router.patch('/questions/:id/restore', requireAuthApi, idParam, handleValidation,
  faqController.restoreQuestion);
router.get('/questions/:id/lifecycle', requireAuthApi, idParam, handleValidation,
  faqController.getQuestionLifecycle);

// ==================================================================
// B. CẤU HÌNH (ngưỡng gộp trùng + FAQ nháp tự động)
// ==================================================================

router.get('/settings', requireAuthApi, faqController.getSettings);
router.patch('/settings', requireAuthApi, updateSettings, handleValidation,
  faqController.updateSettings);

// ==================================================================
// C. QUẢN TRỊ - FAQ
// ==================================================================

// '/admin/summary' phải đứng TRƯỚC '/admin/:id', nếu không 'summary' sẽ bị đọc
// thành một id.
router.get('/admin/summary', requireAuthApi, faqController.getSummary);
router.get('/admin', requireAuthApi, listFaqs, handleValidation, faqController.getAllForAdmin);
router.get('/admin/:id', requireAuthApi, idParam, handleValidation, faqController.getByIdForAdmin);

router.post('/bulk', requireAuthApi, faqBulkAction, handleValidation, faqController.faqBulkAction);

// Thùng rác: 'trash' là đoạn TĨNH nên phải đứng trước '/:id' ở mục D bên dưới,
// nếu không nó sẽ bị bắt như một id (Epic 1, Sprint B Phần 3.1).
router.get('/trash', requireAuthApi, faqController.getFaqTrash);

router.post('/', requireAuthApi, createFaq, handleValidation, faqController.createFaq);

// ==================================================================
// D. CÔNG KHAI - FAQ (các route động, đặt CUỐI)
// ==================================================================

router.get('/', publicFaqFilters, handleValidation, faqController.getPublicIndex);

// Bầu Helpful: KHÔNG có requireAuthApi - khách cũng đánh giá được, và việc chặn
// bấm lại do service lo (khoá theo tài khoản hoặc theo IP).
router.post('/:id/helpful', idParam, voteHelpful, handleValidation, faqController.voteHelpful);

router.patch('/:id/status', requireAuthApi, idParam, changeFaqStatus, handleValidation,
  faqController.changeFaqStatus);
router.patch('/:id', requireAuthApi, idParam, updateFaq, handleValidation, faqController.updateFaq);
router.delete('/:id', requireAuthApi, idParam, handleValidation, faqController.removeFaq);

// --- Vòng đời (Epic 1, Sprint B Phần 3.1) ---
router.patch('/:id/restore', requireAuthApi, idParam, handleValidation,
  faqController.restoreFaq);
router.delete('/:id/purge', requireAuthApi, idParam, handleValidation,
  faqController.purgeFaq);
// '/:id/lifecycle' là tên chính thức (Epic 1, Sprint C Phần 2, Nhiệm vụ 6);
// '/:id/timeline' giữ làm bí danh cũ, cùng một handler.
router.get('/:id/lifecycle', requireAuthApi, idParam, handleValidation,
  faqController.getFaqTimeline);
router.get('/:id/timeline', requireAuthApi, idParam, handleValidation,
  faqController.getFaqTimeline);

router.get('/:id', idParam, handleValidation, faqController.getPublicDetail);

module.exports = router;
