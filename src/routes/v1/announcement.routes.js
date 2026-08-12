// src/routes/v1/announcement.routes.js
const express = require('express');
const announcementController = require('../../controllers/announcement.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachAnnouncementAccess } = require('../../middlewares/announcementAccess.middleware');
const {
  createAnnouncement,
  listAnnouncements,
  listInbox,
  reviewAnnouncement,
  updateSettings,
  announcementIdParam,
  handleValidation
} = require('../../validators/announcement.validator');

const router = express.Router();

// Mọi route trong module này đều cần biết người gọi được làm gì.
// attachAnnouncementAccess KHÔNG chặn khách - nó chỉ tính quyền cho service.
router.use(attachAnnouncementAccess);

// --- Chuông ở header ---
// Khách vẫn gọi được và luôn nhận 0 (xem controller), nên chuông không bao giờ
// làm hỏng trang công khai.
router.get('/unread-count', announcementController.getUnreadCount);

// --- Hộp thông báo của người dùng ---
// Các route TĨNH phải đứng TRƯỚC mọi route động để không bị nuốt mất
// (cùng bài học với '/list' của module Contest).
router.get('/inbox', requireAuthApi, listInbox, handleValidation, announcementController.getInbox);
router.patch('/inbox/read-all', requireAuthApi, announcementController.markAllRead);
router.patch('/inbox/:id/read', requireAuthApi, announcementIdParam, handleValidation,
  announcementController.markRead);
router.delete('/inbox/:id', requireAuthApi, announcementIdParam, handleValidation,
  announcementController.deleteFromInbox);

// --- Tuỳ chọn nhận (Profile > Settings) ---
router.get('/settings', requireAuthApi, announcementController.getSettings);
router.put('/settings', requireAuthApi, updateSettings, handleValidation,
  announcementController.updateSettings);

// --- Thông báo của chính người dùng ---
router.get('/mine', requireAuthApi, listAnnouncements, handleValidation,
  announcementController.getMine);
router.get('/overview', requireAuthApi, announcementController.getOverview);
router.get('/quota', requireAuthApi, announcementController.getQuota);

// --- Quản trị ---
// '/admin/summary' phải đứng TRƯỚC '/admin'. Quyền do service kiểm tra
// (assertIsAdmin); requireAuthApi chỉ chặn người chưa đăng nhập - cùng khuôn
// với module Contest, để một quy tắc không bị quyết định ở hai nơi.
router.get('/admin/summary', requireAuthApi, announcementController.getAdminSummary);
router.get('/admin', requireAuthApi, listAnnouncements, handleValidation,
  announcementController.getAllForAdmin);

// Thùng rác: 'trash' là đoạn TĨNH nên phải đứng trước '/:id/...' bên dưới,
// nếu không nó sẽ bị bắt như một id (Epic 1, Sprint B Phần 3.5).
router.get('/trash', requireAuthApi, announcementController.getTrash);

// --- Tạo (Premium / VIP / Admin; service chặn Free và Guest) ---
router.post('/', requireAuthApi, createAnnouncement, handleValidation,
  announcementController.create);

// --- Duyệt / phát hành / từ chối (chỉ admin - service kiểm tra) ---
router.patch('/:id/approve', requireAuthApi, announcementIdParam, reviewAnnouncement,
  handleValidation, announcementController.approve);
router.patch('/:id/publish', requireAuthApi, announcementIdParam, reviewAnnouncement,
  handleValidation, announcementController.publish);
router.patch('/:id/reject', requireAuthApi, announcementIdParam, reviewAnnouncement,
  handleValidation, announcementController.reject);
router.patch('/:id/archive', requireAuthApi, announcementIdParam, handleValidation,
  announcementController.archive);
router.delete('/:id', requireAuthApi, announcementIdParam, handleValidation,
  announcementController.remove);

// --- Vòng đời (Epic 1, Sprint B Phần 3.5) ---
// Khác số đoạn với '/:id' nên không che nhau. Lưu ý: '/inbox/:id' phía trên là
// thao tác trên BẢN SAO của một người nhận, KHÔNG phải vòng đời của thông báo.
router.patch('/:id/restore', requireAuthApi, announcementIdParam, handleValidation,
  announcementController.restore);
router.delete('/:id/purge', requireAuthApi, announcementIdParam, handleValidation,
  announcementController.purge);
router.get('/:id/lifecycle', requireAuthApi, announcementIdParam, handleValidation,
  announcementController.getLifecycleTimeline);

module.exports = router;
