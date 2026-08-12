// src/routes/v1/setting.routes.js
// Admin Control Center API (Sprint 9 Part 1). Toàn bộ route trong file này là
// admin-only nên chốt authorize('admin') ngay ở đầu, không tự dựng cơ chế
// phân quyền riêng (giống cách '/admin/bulk', '/:id/ban' của Contest làm).
const express = require('express');
const settingController = require('../../controllers/setting.controller');
const { requireAuthApi, authorize } = require('../../middlewares/auth.middleware');
const {
    listSettings,
    settingKeyParam,
    updateSetting,
    handleValidation
} = require('../../validators/setting.validator');

const router = express.Router();

router.use(requireAuthApi, authorize('admin'));

// '/groups' phải đứng TRƯỚC '/:key' để không bị route động nuốt mất.
router.get('/groups', settingController.listGroups);

router.get('/', listSettings, handleValidation, settingController.list);
router.get('/:key', settingKeyParam, handleValidation, settingController.getOne);
router.patch('/:key', settingKeyParam, updateSetting, handleValidation, settingController.update);

module.exports = router;
