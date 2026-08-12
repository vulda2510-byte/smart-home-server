// src/routes/v1/contestSubmission.routes.js
// API cho BÀI DỰ THI (Contest Entries).
//
// Việc NỘP bài nằm dưới cuộc thi (`/contests/:id/entries`) vì bài luôn thuộc về
// một cuộc thi; còn đọc / sửa / xoá một bài cụ thể dùng tài nguyên phẳng
// `/contest-entries/:id` giống cách Recipes và Tips làm.
const express = require('express');
const submissionController = require('../../controllers/contestSubmission.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachContestAccess } = require('../../middlewares/contestAccess.middleware');
const { uploadContestEntryImageSingle } = require('../../middlewares/upload.middleware');
const {
  createSubmission,
  updateSubmission,
  moderateSubmission,
  listSubmissions,
  submissionIdParam,
  handleValidation
} = require('../../validators/contestSubmission.validator');

const router = express.Router();

// attachContestAccess KHÔNG chặn khách - chỉ tính quyền để service lọc dữ liệu.
router.use(attachContestAccess);

// --- Tải ảnh (đặt trước '/:id' để không bị route động nuốt mất) ---
router.post('/image', requireAuthApi, uploadContestEntryImageSingle, submissionController.uploadImage);

// --- Đọc dữ liệu ---
router.get('/', listSubmissions, handleValidation, submissionController.getAll);

// Route TĨNH phải đứng TRƯỚC '/:id'.
router.get('/admin', requireAuthApi, listSubmissions, handleValidation, submissionController.getAllForAdmin);
router.get('/mine', requireAuthApi, submissionController.getMine);

router.get('/:id', submissionIdParam, handleValidation, submissionController.getById);

// --- Sửa / xoá: service kiểm tra quyền sở hữu (chủ bài hoặc admin) ---
router.put('/:id', requireAuthApi, submissionIdParam, updateSubmission, handleValidation, submissionController.update);
router.delete('/:id', requireAuthApi, submissionIdParam, handleValidation, submissionController.delete);

// --- Vòng đời (Epic 1, Sprint B Phần 3.6) ---
// KHÔNG có route purge: bài dự thi không bao giờ bị xoá vĩnh viễn.
router.patch('/:id/restore', requireAuthApi, submissionIdParam, handleValidation,
  submissionController.restore);
router.get('/:id/lifecycle', requireAuthApi, submissionIdParam, handleValidation,
  submissionController.getLifecycleTimeline);

// --- Duyệt / từ chối: service tự chặn nếu không phải admin ---
router.patch('/:id/status', requireAuthApi, submissionIdParam, moderateSubmission, handleValidation,
  submissionController.moderate);

module.exports = router;

// Nộp bài cho một cuộc thi cụ thể - gắn vào router của contests.
module.exports.mountOnContests = (contestRouter) => {
  contestRouter.post('/:id/entries', requireAuthApi, createSubmission, handleValidation,
    submissionController.create);
};
