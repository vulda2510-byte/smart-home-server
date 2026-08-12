// src/routes/v1/index.js
const express = require('express');
const router = express.Router();

const authRoutes = require('./auth.route');
const userRoutes = require('./user.routes');
const recipeRoutes = require('./recipe.routes');
const tipRoutes = require('./tip.routes');
const stripeRoutes = require('./stripe.route'); // Bổ sung dòng này
const contestRoutes = require('./contest.routes'); // Hoặc require('./contest.routes') tùy vị trí file
const faqRoutes = require('./faq.routes'); // Sprint 8 Phần 2 - FAQ Center
const announcementRoutes = require('./announcement.routes'); // Sprint 6
const hallOfFameRoutes = require('./hallOfFame.routes'); // Sprint 5 Extension
const feedbackRoutes = require('./feedback.routes'); // Sprint 7 Phần 2
const contactRoutes = require('./contact.routes'); // Sprint 7 Phần 3
const supportCenterRoutes = require('./supportCenter.routes'); // Sprint 7 Phần 4
const ruleRoutes = require('./rule.routes'); // Sprint 8 Phần 1
const settingRoutes = require('./setting.routes'); // Sprint 9 Part 1
const membershipAdminRoutes = require('./membershipAdmin.routes'); // Sprint 10 Part 1
const membershipAnalyticsRoutes = require('./membershipAnalytics.routes'); // Sprint 10 Part 2
const membershipPlanRoutes = require('./membershipPlan.routes'); // Sprint 10 Part 3
const moderationRoutes = require('./moderation.routes'); // Epic 1 - Sprint C Part 2

router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/recipes', recipeRoutes);
router.use('/tips', tipRoutes);
router.use('/stripe', stripeRoutes); // Bổ sung dòng này
router.use('/contests', contestRoutes);
router.use('/contest-entries', require('./contestSubmission.routes'));
// '/faq' (số ít) là đường dẫn chính thức của module. Giữ '/faqs' làm bí danh để
// mọi lời gọi cũ không gãy.
router.use('/faq', faqRoutes);
router.use('/faqs', faqRoutes);
router.use('/announcements', announcementRoutes);
router.use('/hall-of-fame', hallOfFameRoutes);
router.use('/feedback', feedbackRoutes);
router.use('/contact', contactRoutes);
router.use('/support-center', supportCenterRoutes);
router.use('/rules', ruleRoutes);
router.use('/settings', settingRoutes);
router.use('/membership', membershipAdminRoutes);
// Cùng tiền tố /membership nhưng router riêng: /analytics/* (thống kê, chỉ đọc)
// không chạm vào /admin/* (vận hành).
router.use('/membership', membershipAnalyticsRoutes);
// /plans/* - quản lý SẢN PHẨM gói, không đụng /admin/* (subscription) hay
// /analytics/* (thống kê).
router.use('/membership', membershipPlanRoutes);

// Moderation Center (Epic 1, Sprint C Phần 2). Tiền tố '/admin/moderation' -
// KHÔNG dùng chung tiền tố với module nào, vì đây là tầng điều phối nằm TRÊN
// tất cả các module chứ không thuộc về module nào.
router.use('/admin/moderation', moderationRoutes);

module.exports = router;