// src/routes/v1/contest.routes.js
const express = require('express');
const contestController = require('../../controllers/contest.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachContestAccess } = require('../../middlewares/contestAccess.middleware');
const { checkDailyLimit } = require('../../middlewares/contestAuth.middleware');
const { authorize } = require('../../middlewares/auth.middleware');
const { uploadContestImageSingle } = require('../../middlewares/upload.middleware');
const {
  createContest,
  updateContest,
  listContests,
  listContestsForAdmin,
  banContest,
  bulkContestAction,
  winnerRankParam,
  setWinner,
  publishWinnerAnnouncement,
  contestIdParam,
  handleValidation
} = require('../../validators/contest.validator');

const router = express.Router();

// Mọi route trong module này đều cần biết người gọi được làm gì.
// attachContestAccess KHÔNG chặn khách - nó chỉ tính quyền để service lọc dữ liệu.
router.use(attachContestAccess);

// --- Ghi dữ liệu (bắt buộc đăng nhập) ---
// Đặt trước '/:id' để không bị route động nuốt mất.
router.post('/', requireAuthApi, checkDailyLimit('contest_create'),
  createContest, handleValidation, contestController.create);

// Tải ảnh đại diện. Dùng lại upload.middleware có sẵn (multer -> public/uploads);
// quyền do controller kiểm tra bằng chính assertCanAuthor của service.
router.post('/image', requireAuthApi, uploadContestImageSingle, contestController.uploadImage);

// --- Đọc dữ liệu công khai (đã lọc theo quyền ở service) ---
router.get('/', listContests, handleValidation, contestController.getAll);

// Các route TĨNH phải đứng TRƯỚC '/:id' để không bị route động khớp trước.
// (Trước đây '/list' nằm SAU '/:id' nên không bao giờ chạy tới.)
router.get('/categories', contestController.getCategories);
router.get('/mine', requireAuthApi, contestController.getMine);
router.get('/winners', contestController.getWinners);
router.get('/winners/list', contestController.getWinners);

// --- Quản trị (Sprint 4) ---
// '/admin/summary' và '/admin/bulk' phải đứng TRƯỚC '/admin' và '/:id', nếu
// không route động sẽ nuốt mất chúng (cùng lý do '/list' từng bị '/:id' nuốt).
// Quyền do service kiểm tra; requireAuthApi chỉ chặn người chưa đăng nhập.
router.get('/admin/summary', requireAuthApi, contestController.getAdminSummary);
router.post('/admin/bulk', requireAuthApi, bulkContestAction, handleValidation, contestController.bulkAction);
router.get('/admin', requireAuthApi, listContestsForAdmin, handleValidation, contestController.getAllForAdmin);

// --- Chấm giải & trao giải (Sprint 5) ---
// Hai đoạn nên KHÔNG đụng '/winners' (một đoạn) đã đăng ký ở trên; vẫn đặt
// trước '/:id' cho cùng một trật tự với phần còn lại của file.
// Quyền admin do service kiểm tra (assertIsAdmin) - không thêm authorize() ở
// đây để tránh hai chỗ cùng quyết định một quy tắc.
router.get('/:id/winners', contestIdParam, handleValidation, contestController.getWinnersForContest);
router.put('/:id/winners/:rank', requireAuthApi, contestIdParam, winnerRankParam, setWinner,
  handleValidation, contestController.setWinner);
router.delete('/:id/winners/:rank', requireAuthApi, contestIdParam, winnerRankParam,
  handleValidation, contestController.removeWinner);

// --- Contest Winner Announcement (Sprint 5 completion pass) ---
// Tái sử dụng nguyên vẹn announcement.service (Sprint 6); route chỉ đứng cạnh
// hai route chấm giải ở trên cho dễ đọc. Quyền admin do service kiểm tra.
router.get('/:id/winners/:rank/announcement', requireAuthApi, contestIdParam, winnerRankParam,
  handleValidation, contestController.getWinnerAnnouncementPreview);
router.patch('/:id/winners/:rank/announcement/publish', requireAuthApi, contestIdParam, winnerRankParam,
  publishWinnerAnnouncement, handleValidation, contestController.publishWinnerAnnouncement);

router.get('/:id', contestIdParam, handleValidation, contestController.getById);

// --- Sửa / xoá: service kiểm tra quyền sở hữu (chủ cuộc thi hoặc admin) ---
router.put('/:id', requireAuthApi, contestIdParam, updateContest, handleValidation, contestController.update);
router.delete('/:id', requireAuthApi, contestIdParam, handleValidation, contestController.delete);

// --- Vòng đời (Epic 1, Sprint B Phần 3.6) ---
// Khác số đoạn với '/:id' nên không che nhau, và cũng không đụng
// '/:id/winners/:rank' vì khác đoạn cuối.
router.patch('/:id/restore', requireAuthApi, contestIdParam, handleValidation,
  contestController.restore);
router.delete('/:id/purge', requireAuthApi, contestIdParam, handleValidation,
  contestController.purge);
router.get('/:id/lifecycle', requireAuthApi, contestIdParam, handleValidation,
  contestController.getLifecycleTimeline);

// --- Bài dự thi (Sprint 2) ---
// Nộp bài thuộc về cuộc thi nên đăng ký ngay trên router này; phần đọc/sửa/xoá
// một bài cụ thể nằm ở /api/v1/contest-entries.
require('./contestSubmission.routes').mountOnContests(router);

// Đường dẫn cũ '/:id/submit' giữ lại để không gãy liên kết đã phát hành;
// nó dùng CHUNG service với '/:id/entries' nên không có nhánh logic thứ hai.
router.post('/:id/submit', requireAuthApi, contestController.submitEntry);
router.post('/like', requireAuthApi, contestController.toggleLike);
router.post('/comments', requireAuthApi, checkDailyLimit('comment'), contestController.addComment);

// --- Admin ---
router.patch('/:id/ban', requireAuthApi, authorize('admin'),
  contestIdParam, banContest, handleValidation, contestController.toggleBan);

module.exports = router;
