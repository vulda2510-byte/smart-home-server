// src/routes/v1/moderation.routes.js
// Moderation Center API (Epic 1, Sprint C Phần 2, hợp đồng hoá ở Phần 2.5).
// CHỈ JSON, CHỈ ĐỌC.
//
// Toàn bộ route trong file này là admin-only nên chốt authorize('admin') ngay ở
// đầu, không dựng cơ chế phân quyền riêng - giống setting.routes và
// '/contests/:id/ban'. Vai trò 'moderator' CHƯA tồn tại trong hệ thống; khi nó
// ra đời thì chỗ sửa là dòng authorize dưới đây và moderation.service.resolveScope,
// không phải rải thêm điều kiện ở từng route.
//
// MỌI route dùng CHUNG một bộ lọc (`moderationFilters`) - không route nào có bộ
// tham số riêng. Đó chính là hợp đồng lọc/sắp xếp/phân trang của Nhiệm vụ 8-10.
//
// KHÔNG có route ghi ở đây: Sprint C Phần 2 không cho phép Moderation Center
// chuyển trạng thái. Mọi thao tác vẫn đi qua API sẵn có của từng module.
const express = require('express');
const moderationController = require('../../controllers/moderation.controller');
const { requireAuthApi, authorize } = require('../../middlewares/auth.middleware');
const {
  moderationFilters,
  bulkBody,
  queueKeyParam,
  timelineParams,
  handleValidation
} = require('../../validators/moderation.validator');

const router = express.Router();

router.use(requireAuthApi, authorize('admin'));

// Các đường TĨNH đứng trước đường có tham số - cùng lý do '/list' từng bị
// '/:id' nuốt ở contest.routes.
router.get('/contract', moderationController.getContract);
router.get('/dashboard', moderationFilters, handleValidation, moderationController.getDashboard);
router.get('/trash', moderationFilters, handleValidation, moderationController.getTrash);
router.get('/archived', moderationFilters, handleValidation, moderationController.getArchived);
router.get('/activity', moderationFilters, handleValidation, moderationController.getActivity);
router.get('/modules', moderationController.getModules);
router.get('/events', moderationFilters, handleValidation, moderationController.getEvents);
router.get('/bulk', moderationController.describeBulk);

// Thao tác hàng loạt (Sprint C Phần 5) - ĐƯỜNG GHI DUY NHẤT của Moderation API.
// Nó KHÔNG tự chuyển trạng thái: mỗi mục vẫn đi qua service của module ->
// adapter -> engine, đúng đường mà thao tác một mục đi.
router.post('/bulk', bulkBody, handleValidation, moderationController.runBulk);

// Hàng đợi theo tên - phủ cả những hàng đợi không có lối tắt riêng ở trên.
// Tên hàng đợi không hợp lệ do service từ chối (400 kèm danh sách hợp lệ), nên
// validator ở đây chỉ kiểm tra hình dạng chuỗi.
router.get('/queues/:queue', queueKeyParam, moderationFilters, handleValidation,
  moderationController.getQueue);

// Timeline hợp nhất: một đường cho cả 11 module (Phần 2, Nhiệm vụ 6). KHÔNG thay
// thế '/api/v1/<module>/:id/lifecycle' - hai đường cùng đọc một bảng.
router.get('/timeline/:entityType/:entityId', timelineParams, moderationFilters,
  handleValidation, moderationController.getTimeline);

module.exports = router;
