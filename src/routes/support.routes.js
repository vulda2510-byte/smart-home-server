// src/routes/support.routes.js
// Route cho các TRANG của Support Center (render EJS).
// About Us nằm ở about.routes.js; API JSON nằm ở routes/v1/feedback.routes.js và
// routes/v1/contact.routes.js.
//
// Support Center có đúng HAI lối đi, và cả hai đều được khai báo ở
// aboutService.getSupportCards() - hai đường dẫn dưới đây phải khớp với nó.
const express = require('express');
const feedbackController = require('../controllers/feedback.controller');
const { attachFeedbackAccess } = require('../middlewares/feedbackAccess.middleware');
const contactController = require('../controllers/contact.controller');
const { attachContactAccess } = require('../middlewares/contactAccess.middleware');

const router = express.Router();

// Trang công khai: khách và thành viên đều gửi được góp ý, nên KHÔNG có
// requireAuth. attachFeedbackAccess chỉ gắn quyền để view biết có cần hỏi
// thông tin liên hệ hay không.
router.get('/support/feedback', attachFeedbackAccess, feedbackController.renderPublicPage);

// --- Contact (Sprint 7, Phần 3) ---
// Cùng khuôn với Feedback: khách LÀ người gửi hợp lệ nên tuyệt đối không thêm
// requireAuth ở đây. Chống spam do contact.service kiểm.
router.get('/support/contact', attachContactAccess, contactController.renderPublicPage);

module.exports = router;
