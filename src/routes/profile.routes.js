// src/routes/profile.routes.js
const express = require('express');
const profileController = require('../controllers/profile.controller');
const { requireAuth } = require('../middlewares/auth.middleware');
const { attachRecipeAccess } = require('../middlewares/recipeAccess.middleware');
const { attachTipAccess } = require('../middlewares/tipAccess.middleware');
const { attachContestAccess } = require('../middlewares/contestAccess.middleware');
const { attachAnnouncementAccess } = require('../middlewares/announcementAccess.middleware');
const announcementController = require('../controllers/announcement.controller');
const { attachFeedbackAccess } = require('../middlewares/feedbackAccess.middleware');
const feedbackController = require('../controllers/feedback.controller');
const { attachContactAccess } = require('../middlewares/contactAccess.middleware');
const contactController = require('../controllers/contact.controller');
const { attachFaqAccess } = require('../middlewares/faqAccess.middleware');
const faqController = require('../controllers/faq.controller');

const router = express.Router();

router.get('/profile', requireAuth, (req, res) => res.redirect('/profile/dashboard'));
router.get('/profile/dashboard', requireAuth, profileController.getDashboard);
// attachRecipeAccess để controller biết người dùng có quyền đăng công thức hay
// không, và để recipeService dựng thẻ với đúng cấp gói của người xem.
router.get('/profile/recipes', requireAuth, attachRecipeAccess, profileController.getRecipes);
// attachTipAccess để controller biết người dùng có quyền đăng tip hay không
// (hiện/ẩn nút "New Tip") mà không phải tự tính lại cấp thành viên.
router.get('/profile/tips', requireAuth, attachTipAccess, profileController.getTips);
// --- Contest Center (Sprint 3) ---
// attachContestAccess để controller biết người dùng có quyền tổ chức / nộp bài
// hay không mà không phải tự tính lại cấp thành viên.
//
// THỨ TỰ: '/profile/contests' phải đứng TRƯỚC '/profile/contests/:id/statistics'
// chỉ để đọc cho dễ - hai đường dẫn không che nhau vì khác số đoạn.
router.get('/profile/contest-center', requireAuth, attachContestAccess, profileController.getContestCenter);
router.get('/profile/contests', requireAuth, attachContestAccess, profileController.getMyContests);
router.get('/profile/contests/:id/statistics', requireAuth, attachContestAccess, profileController.getContestStatistics);
router.get('/profile/contest-entries', requireAuth, attachContestAccess, profileController.getContestEntries);
// --- Announcement (Sprint 6) ---
// Announcement KHÔNG có trang độc lập: nó là một module bên trong Profile,
// dùng đúng layout và sidebar của các mục còn lại. attachAnnouncementAccess để
// controller nhận cùng object quyền mà Recipe / Tip / Contest đang dùng.
router.get('/profile/announcements', requireAuth, attachAnnouncementAccess,
    announcementController.renderProfilePage);

// --- Feedback (Sprint 7, Phần 2) ---
// Người dùng chỉ xem góp ý của CHÍNH MÌNH; phạm vi do service ép (scope
// userId), không phải do query string.
router.get('/profile/feedback', requireAuth, attachFeedbackAccess,
    feedbackController.renderProfilePage);

// --- Contact (Sprint 7, Phần 3) ---
// Cùng quy tắc với Feedback: người dùng chỉ xem yêu cầu của CHÍNH MÌNH; phạm vi
// do service ép (scope userId), không phải do query string.
router.get('/profile/contact', requireAuth, attachContactAccess,
    contactController.renderProfilePage);

// --- My Questions (Sprint 8, Phần 2) ---
// Cùng quy tắc với Feedback / Contact: người dùng chỉ xem câu hỏi của CHÍNH
// MÌNH; phạm vi do service ép (scope userId), không phải do query string.
router.get('/profile/questions', requireAuth, attachFaqAccess,
    faqController.renderProfilePage);

router.get('/profile/subscription', requireAuth, profileController.getSubscription);
router.get('/profile/settings', requireAuth, profileController.getSettings);

module.exports = router;
