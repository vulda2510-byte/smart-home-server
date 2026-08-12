// src/routes/rule.routes.js
// Route cho các TRANG công khai của module Rule (render EJS).
// API JSON nằm ở routes/v1/rule.routes.js; trang quản trị ở admin.routes.js.
//
// Ba nhóm quy định KHÔNG có ba file route: chúng là cùng một trang với một tham
// số khác nhau (/rules/:slug), đúng tinh thần "one shared Rules module".
const express = require('express');
const ruleController = require('../controllers/rule.controller');
const { attachRuleAccess } = require('../middlewares/ruleAccess.middleware');
const { publicRuleFilters, handleValidation } = require('../validators/rule.validator');

const router = express.Router();

// Trang tổng: ba lối vào. Công khai - KHÔNG có requireAuth, vì người chưa có
// tài khoản cũng phải đọc được luật trước khi quyết định tham gia.
router.get('/rules', attachRuleAccess, ruleController.renderIndex);

/**
 * Một nhóm: /rules/website, /rules/recipes, /rules/contests.
 *
 * Dùng THAM SỐ chứ không đăng ký ba đường dẫn cứng - thêm một nhóm quy định sau
 * này chỉ là thêm một dòng vào Rule.TYPE_META, không phải thêm route.
 *
 * Đoạn slug lạ được service ném 404 và controller đẩy sang next(), nên nó rơi
 * vào trang 404 chuẩn của ứng dụng.
 */
router.get('/rules/:slug', attachRuleAccess, publicRuleFilters, handleValidation,
  ruleController.renderType);

module.exports = router;
