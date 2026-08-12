// src/routes/admin.routes.js
// Toàn bộ trang khu Quản trị. Trước đây /admin/dashboard được render thẳng
// trong app.js (không qua controller) - giờ đi đúng chuỗi
// Route -> Controller -> Service -> Repository -> View như các module khác.
const express = require('express');
const adminController = require('../controllers/admin.controller');
const { authorize } = require('../middlewares/auth.middleware');
const { attachContestAccess } = require('../middlewares/contestAccess.middleware');
const { attachAnnouncementAccess } = require('../middlewares/announcementAccess.middleware');
const announcementController = require('../controllers/announcement.controller');
const { attachHallOfFameAccess } = require('../middlewares/hallOfFameAccess.middleware');
const hallOfFameController = require('../controllers/hallOfFame.controller');
const { attachFeedbackAccess } = require('../middlewares/feedbackAccess.middleware');
const feedbackController = require('../controllers/feedback.controller');
const { attachContactAccess } = require('../middlewares/contactAccess.middleware');
const contactController = require('../controllers/contact.controller');
const { attachSupportAccess } = require('../middlewares/supportAccess.middleware');
const supportCenterController = require('../controllers/supportCenter.controller');
const { attachRuleAccess } = require('../middlewares/ruleAccess.middleware');
const ruleController = require('../controllers/rule.controller');
const { attachFaqAccess } = require('../middlewares/faqAccess.middleware');
const faqController = require('../controllers/faq.controller');
const settingController = require('../controllers/setting.controller');
const membershipController = require('../controllers/membership.controller');
const membershipAnalyticsController = require('../controllers/membershipAnalytics.controller');
const membershipPlanController = require('../controllers/membershipPlan.controller');
const moderationController = require('../controllers/moderation.controller');

const router = express.Router();

// Một chốt chặn duy nhất cho cả khu: authorize('admin') đã có sẵn, không tạo
// cơ chế phân quyền riêng cho admin.
router.use('/admin', authorize('admin'));

router.get('/admin', (req, res) => res.redirect('/admin/dashboard'));
router.get('/admin/dashboard', adminController.getDashboard);
router.get('/admin/recipes', adminController.getRecipes);
router.get('/admin/tips', adminController.getTips);

// Quản lý cuộc thi (Sprint 4). attachContestAccess để service nhận đúng object
// quyền mà mọi nhánh Contest khác đang dùng - không tự dựng access riêng.
// '/admin/contests' phải đứng TRƯỚC '/admin/contests/:id' cho dễ đọc; hai
// đường dẫn khác số đoạn nên không che nhau.
router.get('/admin/contests', attachContestAccess, adminController.getContests);
router.get('/admin/contests/:id', attachContestAccess, adminController.getContestDetail);

router.get('/admin/contest-entries', adminController.getContestEntries);

// Quản lý thông báo (Sprint 6) - thay trang giữ chỗ cũ.
// attachAnnouncementAccess để controller nhận đúng object quyền dùng chung.
router.get('/admin/announcements', attachAnnouncementAccess, announcementController.renderAdminPage);

// Hall of Fame (Sprint 5 Extension) - TRANG MỚI, không thay Contest Management.
// Đây là tầng quản lý trưng bày đặt trên contest_winners; việc chọn người thắng
// vẫn chỉ diễn ra ở /admin/contests/:id > Winner Panel.
router.get('/admin/hall-of-fame', attachHallOfFameAccess, hallOfFameController.renderAdminPage);

// Hộp thư góp ý (Sprint 7, Phần 2) - thay trang giữ chỗ cũ.
router.get('/admin/feedback', attachFeedbackAccess, feedbackController.renderAdminPage);

// Hộp thư liên hệ (Sprint 7, Phần 3). Tách khỏi /admin/feedback vì đây là kênh
// CHỜ HỒI ÂM: mỗi dòng là một việc phải trả lời, còn góp ý thì không nhất thiết.
router.get('/admin/contact', attachContactAccess, contactController.renderAdminPage);

// Support Center (Sprint 7, Phần 4) - bảng số liệu HỢP NHẤT của Feedback +
// Contact, cộng tra cứu mã phiếu. Không thay hai trang trên: đây là tầng nhìn
// tổng, còn việc xử lý từng phiếu vẫn ở đúng hộp thư của nó.
router.get('/admin/support-center', attachSupportAccess, supportCenterController.renderAdminPage);

// Rule Management (Sprint 8, Phần 1) - MỘT trang cho cả ba nhóm quy định.
// Thay cho trang tĩnh /contests/rules cũ; Contest Rules nay chỉ là một `type`.
router.get('/admin/rules', attachRuleAccess, ruleController.renderAdminPage);

// FAQ Management (Sprint 8, Phần 2) - MỘT trang cho cả Published FAQ, Question
// Queue, Top Asked và thống kê. Thay trang giữ chỗ cũ.
router.get('/admin/faq', attachFaqAccess, faqController.renderAdminPage);

// Moderation Dashboard (Epic 1, Sprint C Phần 3) - tầng nhìn TỔNG của vòng đời
// trên cả 11 module. CHỈ ĐỌC: khôi phục/xoá/purge vẫn ở đúng trang của từng
// module, còn Trash Center là việc của Phần 4.
//
// Không cần middleware quyền riêng: '/admin' đã chốt authorize('admin') ở đầu
// file, và API mà trang gọi cũng tự chốt lần nữa.
router.get('/admin/moderation', moderationController.renderAdminPage);

// Hàng đợi + Trash Center + chi tiết mục (Sprint C Phần 4).
// Đường TĨNH đứng TRƯỚC đường có tham số, cùng lý do '/list' từng bị '/:id'
// nuốt ở contest.routes. '/queues/trash' được controller chuyển hướng sang
// '/trash' để một hàng đợi không có hai địa chỉ.
router.get('/admin/moderation/trash', moderationController.renderTrashPage);
router.get('/admin/moderation/queues', moderationController.renderQueuePage);
router.get('/admin/moderation/queues/:queue', moderationController.renderQueuePage);
router.get('/admin/moderation/items/:entityType/:entityId', moderationController.renderItemPage);

// Admin Control Center (Sprint 9 Part 1) - thay trang giữ chỗ cũ.
router.get('/admin/website-settings', settingController.renderControlCenter);

// Membership Admin Center (Sprint 10 Part 1) - quản lý SUBSCRIPTION/MEMBER,
// khác với '/admin/membership-plans' (giữ chỗ - sửa giá/tính năng của gói,
// chưa xây trong sprint này). '/admin/membership/subscriptions' đứng TRƯỚC
// '/admin/membership/subscriptions/:id' cho dễ đọc; khác số đoạn nên không che nhau.
router.get('/admin/membership', membershipController.renderAdminDashboard);
router.get('/admin/membership/subscriptions', membershipController.renderAdminSubscriptions);
router.get('/admin/membership/subscriptions/:id', membershipController.renderAdminMemberDetail);

// Analytics & Reporting (Sprint 10 Part 2) - CHỈ ĐỌC, controller riêng.
router.get('/admin/membership/analytics', membershipAnalyticsController.renderAnalytics);

// Membership Plans (Sprint 10 Part 3) - quản lý SẢN PHẨM gói. Thay cho trang
// giữ chỗ cũ; khác hẳn '/admin/membership' (quản lý người đăng ký).
router.get('/admin/membership-plans', membershipPlanController.renderAdminPage);

// Các mục chưa triển khai: đăng ký TỪNG đường dẫn cụ thể theo danh sách trong
// controller, nên đường dẫn lạ vẫn rơi xuống 404 thay vì lọt vào trang giữ chỗ.
// (Express 5 không còn hỗ trợ regex nội tuyến trong tham số route.)
adminController.PLACEHOLDER_SECTIONS.forEach(section => {
    router.get(`/admin/${section}`, (req, res, next) => {
        req.params.section = section;
        return adminController.getPlaceholder(req, res, next);
    });
});

module.exports = router;
