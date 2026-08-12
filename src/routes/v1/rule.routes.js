// src/routes/v1/rule.routes.js
// API JSON của module Rule (Sprint 8, Phần 1).
// Route cho các TRANG nằm ở routes/rule.routes.js và admin.routes.js.
const express = require('express');
const ruleController = require('../../controllers/rule.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const { attachRuleAccess } = require('../../middlewares/ruleAccess.middleware');
const {
  listRules,
  publicRuleFilters,
  createRule,
  updateRule,
  setPublished,
  bulkAction,
  reorderRules,
  ruleIdParam,
  handleValidation
} = require('../../validators/rule.validator');

const router = express.Router();

// Mọi route đều cần biết người gọi là ai. attachRuleAccess KHÔNG chặn khách -
// quy định là nội dung công khai.
router.use(attachRuleAccess);

// --- Công khai ---
// Các route TĨNH phải đứng TRƯỚC mọi route động để không bị '/:id' nuốt mất
// (cùng bài học với '/list' của module Contest).
router.get('/overview', ruleController.getOverview);
router.get('/type/:slug', publicRuleFilters, handleValidation, ruleController.getByType);

// --- Quản trị ---
// '/admin/summary' phải đứng TRƯỚC '/admin'. Quyền do service kiểm tra
// (assertIsAdmin); requireAuthApi chỉ chặn người chưa đăng nhập - cùng khuôn với
// Contest / Feedback / Contact.
router.get('/admin/summary', requireAuthApi, ruleController.getSummary);
router.get('/admin', requireAuthApi, listRules, handleValidation, ruleController.getAllForAdmin);

// Thao tác hàng loạt và sắp xếp: đứng trước '/:id' vì 'bulk'/'reorder' là đoạn tĩnh.
router.post('/bulk', requireAuthApi, bulkAction, handleValidation, ruleController.bulkAction);
router.put('/reorder', requireAuthApi, reorderRules, handleValidation, ruleController.reorder);

// Thùng rác: 'trash' là đoạn TĨNH nên phải đứng trước '/:id', nếu không nó sẽ
// bị bắt như một id (Epic 1, Sprint B Phần 3.1).
router.get('/trash', requireAuthApi, ruleController.getTrash);

// Tạo mới - chỉ admin, service chặn.
router.post('/', requireAuthApi, createRule, handleValidation, ruleController.create);

// --- Thao tác trên một mục ---
// '/:id/published' đứng trước '/:id' cho dễ đọc; hai đường dẫn khác số đoạn nên
// không che nhau.
router.patch('/:id/published', requireAuthApi, ruleIdParam, setPublished, handleValidation,
  ruleController.setPublished);
router.get('/:id', requireAuthApi, ruleIdParam, handleValidation, ruleController.getById);
router.patch('/:id', requireAuthApi, ruleIdParam, updateRule, handleValidation,
  ruleController.update);
router.delete('/:id', requireAuthApi, ruleIdParam, handleValidation, ruleController.remove);

// --- Vòng đời (Epic 1, Sprint B Phần 3.1) ---
// Khác số đoạn với '/:id' nên không che nhau.
router.patch('/:id/restore', requireAuthApi, ruleIdParam, handleValidation,
  ruleController.restore);
router.delete('/:id/purge', requireAuthApi, ruleIdParam, handleValidation,
  ruleController.purge);
// '/:id/lifecycle' là tên chính thức (Epic 1, Sprint C Phần 2, Nhiệm vụ 6);
// '/:id/timeline' giữ làm bí danh cũ, cùng một handler.
router.get('/:id/lifecycle', requireAuthApi, ruleIdParam, handleValidation,
  ruleController.getTimeline);
router.get('/:id/timeline', requireAuthApi, ruleIdParam, handleValidation,
  ruleController.getTimeline);

module.exports = router;
