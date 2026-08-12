// src/routes/about.routes.js
// Route cho TRANG About Us (render EJS) - cửa vào công khai của Support Center.
//
// Đặt cùng chỗ với recipe.routes / contest.routes thay vì viết thẳng vào app.js,
// để trang này đi qua controller -> service đúng như các module còn lại.
const express = require('express');
const aboutController = require('../controllers/about.controller');

const router = express.Router();

// Đường dẫn chính thức.
router.get('/about', aboutController.renderAboutPage);

/**
 * '/support' và '/about-us' đưa về đúng một trang.
 *
 * Đề bài nói rõ Support Center KHÔNG có dashboard riêng nào ngoài About Us, nên
 * gốc '/support' không dựng thêm trang mới mà chuyển hướng - vừa đúng yêu cầu,
 * vừa tránh việc người dùng gõ tay '/support' rồi rơi vào 404.
 */
router.get('/support', (req, res) => res.redirect(301, '/about'));
router.get('/about-us', (req, res) => res.redirect(301, '/about'));

module.exports = router;
