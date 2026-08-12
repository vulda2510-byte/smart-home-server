// src/routes/faq.routes.js
// Route cho các TRANG công khai của FAQ Center (render EJS).
// API JSON nằm ở routes/v1/faq.routes.js; trang quản trị ở admin.routes.js;
// "My Questions" ở profile.routes.js.
//
// FAQ là một phần của HELP CENTER công khai và TÁCH KHỎI Support Center: người
// dùng đọc FAQ trước, còn vướng thì mới đi tiếp sang Feedback / Contact.
const express = require('express');
const faqController = require('../controllers/faq.controller');
const { attachFaqAccess } = require('../middlewares/faqAccess.middleware');
const { publicFaqFilters, handleValidation } = require('../validators/faq.validator');

const router = express.Router();

// Trang chính. Công khai - KHÔNG có requireAuth, vì tìm được câu trả lời trước
// khi phải đăng nhập chính là điểm tồn tại của Help Center.
router.get('/faq', attachFaqAccess, publicFaqFilters, handleValidation,
  faqController.renderIndex);

/**
 * Chi tiết một mục: /faq/:id.
 *
 * Đây là nơi DUY NHẤT tăng lượt xem - API nội bộ không tăng, nếu không mỗi lần
 * khu quản trị xem trước sẽ tự bơm số cho chính mục đó.
 *
 * Id lạ được service ném 404 và controller đẩy sang next(), nên nó rơi vào trang
 * 404 chuẩn của ứng dụng thay vì dựng một trang rỗng trông như thật.
 */
router.get('/faq/:id', attachFaqAccess, faqController.renderDetail);

module.exports = router;
