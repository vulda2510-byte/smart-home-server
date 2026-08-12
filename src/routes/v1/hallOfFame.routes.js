// src/routes/v1/hallOfFame.routes.js
const express = require('express');
const hallOfFameController = require('../../controllers/hallOfFame.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachHallOfFameAccess } = require('../../middlewares/hallOfFameAccess.middleware');
const {
  listHallOfFame,
  updateHallOfFame,
  revokeHallOfFame,
  actionOptions,
  hallOfFameIdParam,
  handleValidation
} = require('../../validators/hallOfFame.validator');

const router = express.Router();

// Mọi route đều cần biết người gọi được làm gì.
// attachHallOfFameAccess KHÔNG chặn khách - nó chỉ tính quyền cho service.
router.use(attachHallOfFameAccess);

// --- Công khai: trang /contests/winners ---
// Service ép cứng status=active + is_public=true nên không query string nào
// lộ được bản ẩn hay bản đã thu hồi ra ngoài.
router.get('/', listHallOfFame, handleValidation, hallOfFameController.getPublic);

// --- Quản trị ---
// '/admin/summary' phải đứng TRƯỚC '/admin' và cả hai phải đứng TRƯỚC '/:id',
// nếu không route động sẽ nuốt mất chúng (cùng bài học với '/list' của Contest).
// Quyền admin do service kiểm tra (assertIsAdmin); requireAuthApi chỉ chặn
// người chưa đăng nhập - cùng khuôn với Contest và Announcement.
router.get('/admin/summary', requireAuthApi, hallOfFameController.getSummary);
router.get('/admin', requireAuthApi, listHallOfFame, handleValidation,
  hallOfFameController.getAllForAdmin);

router.get('/:id', requireAuthApi, hallOfFameIdParam, handleValidation,
  hallOfFameController.getById);

// --- Sửa nội dung trưng bày ---
// KHÔNG có route POST: Hall of Fame không được tạo người thắng. Việc đó chỉ
// xảy ra ở PUT /api/v1/contests/:id/winners/:rank (Contest Judging).
// Cũng KHÔNG có route DELETE: "Delete is NOT allowed" - thu hồi thay cho xoá.
router.put('/:id', requireAuthApi, hallOfFameIdParam, updateHallOfFame,
  handleValidation, hallOfFameController.update);

router.patch('/:id/publish', requireAuthApi, hallOfFameIdParam, actionOptions,
  handleValidation, hallOfFameController.publish);
router.patch('/:id/hide', requireAuthApi, hallOfFameIdParam, actionOptions,
  handleValidation, hallOfFameController.hide);
router.patch('/:id/feature', requireAuthApi, hallOfFameIdParam, actionOptions,
  handleValidation, hallOfFameController.feature);
router.patch('/:id/unfeature', requireAuthApi, hallOfFameIdParam, actionOptions,
  handleValidation, hallOfFameController.unfeature);
router.patch('/:id/revoke', requireAuthApi, hallOfFameIdParam, revokeHallOfFame,
  handleValidation, hallOfFameController.revoke);
router.patch('/:id/restore', requireAuthApi, hallOfFameIdParam, actionOptions,
  handleValidation, hallOfFameController.restore);

module.exports = router;
