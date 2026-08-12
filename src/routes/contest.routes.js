// src/routes/contest.routes.js
// Route cho các TRANG (render EJS) của module Contests.
// API JSON nằm ở routes/v1/contest.routes.js.
//
// Trước đây các trang /contests/* được viết thẳng trong app.js và chỉ res.render()
// nên không có bước kiểm tra quyền nào ở server. Giờ chúng đi qua controller
// giống recipes/tips để giữ đúng mô hình MVC.
const express = require('express');
const contestController = require('../controllers/contest.controller');
const submissionController = require('../controllers/contestSubmission.controller');
const hallOfFameController = require('../controllers/hallOfFame.controller');
const { attachContestAccess } = require('../middlewares/contestAccess.middleware');
const { requireAuth } = require('../middlewares/auth.middleware');

const router = express.Router();

// Danh sách cuộc thi (trang chính của module).
router.get('/contests/list', attachContestAccess, contestController.renderList);

// Hall of Fame công khai (Sprint 5 Extension). Đoạn tĩnh 'winners' nên đặt
// cùng nhóm với '/contests/list'; trước đây trang này render thẳng trong
// app.js nên bộ lọc "Năm" phải ghi cứng trong markup.
router.get('/contests/winners', hallOfFameController.renderPublicPage);

// Trang chi tiết. Đặt TRƯỚC '/contests/:id/...' vì 'detail' là đoạn tĩnh.
// Trước đây route này nằm thẳng trong app.js và render không qua kiểm tra nào,
// nên cuộc thi bị khoá vẫn mở được bằng đường dẫn trực tiếp.
router.get('/contests/detail/:id', attachContestAccess, contestController.renderDetail);

// --- Bài dự thi (Sprint 2) ---
// Khai báo TRƯỚC '/contests/:id/edit' để 'entries' không bị hiểu là một id.
router.get('/contests/entries/detail/:id', attachContestAccess, submissionController.renderDetail);
router.get('/contests/entries/:id/edit', requireAuth, attachContestAccess, submissionController.renderEditForm);
router.get('/contests/:id/enter', requireAuth, attachContestAccess, submissionController.renderCreateForm);

// Form Tạo phải đứng TRƯỚC '/contests/:id', nếu không '/contests/new' sẽ bị
// hiểu là xem chi tiết cuộc thi có id = 'new'.
router.get('/contests/new', requireAuth, attachContestAccess, contestController.renderCreateForm);
router.get('/contests/:id/edit', requireAuth, attachContestAccess, contestController.renderEditForm);

module.exports = router;
