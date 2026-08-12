require('dotenv').config();
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

// 1. IMPORT MODELS, CONTROLLERS & MIDDLEWARES

const v1Router = require('./routes/v1');
const apiRoutes = require('./routes');
const profileRoutes = require('./routes/profile.routes');
const membershipRoutes = require('./routes/membership.routes');
const recipePageRoutes = require('./routes/recipe.routes');
const tipPageRoutes = require('./routes/tip.routes');
const contestPageRoutes = require('./routes/contest.routes');
const aboutPageRoutes = require('./routes/about.routes');
const supportPageRoutes = require('./routes/support.routes');
const rulePageRoutes = require('./routes/rule.routes');
const faqPageRoutes = require('./routes/faq.routes');
const adminRoutes = require('./routes/admin.routes');
const stripeController = require('./controllers/stripe.controller');
const healthController = require('./controllers/health.controller');
const notFoundMiddleware = require('./middlewares/notFound.middleware');
const errorMiddleware = require('./middlewares/error.middleware');
const maintenanceMiddleware = require('./middlewares/maintenance.middleware');
const siteSettingsMiddleware = require('./middlewares/siteSettings.middleware');
const { requireAuth, requireGuest, authorize } = require('./middlewares/auth.middleware');
const settingService = require('./services/setting.service');
const logger = require('./config/logger');

// KHỞI TẠO APP
const app = express();

// 2. CONFIGURE VIEW ENGINE & STATIC FILES
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, '../public')));

// 3. STRIPE WEBHOOK (BẮT BUỘC ĐẶT TRƯỚC express.json())
// Verify chữ ký Stripe cần đúng chuỗi byte gốc; nếu để express.json() parse trước
// thì chữ ký luôn sai và mọi webhook đều bị từ chối.
app.post(
    '/api/v1/stripe/webhook',
    express.raw({ type: 'application/json' }),
    stripeController.handleWebhook
);

// 4. BODY PARSERS & COOKIE PARSER (BẮT BUỘC ĐẶT TRƯỚC ROUTES)
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// 4. GLOBAL AUTHENTICATION STATE MIDDLEWARE
// Sprint 9 Part 4: khoa doc tu Control Center (security.jwt_secret), voi
// allow_environment_override=true / environment_key='JWT_SECRET' nen khi
// .env co JWT_SECRET thi hanh vi giu nguyen y het truoc day - chi khi KHONG
// co bien moi truong thi gia tri moi thuc su lay tu DB thay vi literal
// 'your_fallback_secret' ghi cung ba noi khac nhau (app.js/auth.controller/antiSpam).
app.use(async (req, res, next) => {
    const token = req.cookies.token;

    if (token) {
        try {
            const jwtSecret = (await settingService.get('security.jwt_secret')) || 'your_fallback_secret';
            const decoded = jwt.verify(token, jwtSecret);
            res.locals.user = decoded;
        } catch (err) {
            if (logger && logger.error) {
                logger.error("Token invalid or expired");
            }
            res.locals.user = null;
        }
    } else {
        res.locals.user = null;
    }
    next();
});

// Cong bao tri (Sprint 9 Part 2) - dat SAU khi biet res.locals.user, TRUOC
// moi route trang/API de gate toan site dong nhat. /admin, /login, /logout,
// /api/v1/auth, /health luon duoc bo qua (xem middlewares/maintenance.middleware.js).
app.use(maintenanceMiddleware);

// Branding dung chung cho header/footer (Sprint 9 Part 4) - xem
// middlewares/siteSettings.middleware.js. Dat SAU maintenance de trang bao
// tri (render truc tiep, khong qua header/footer) khong phai cho vo ich.
app.use(siteSettingsMiddleware);

// VIEW ROUTES

// --- A. Public Pages ---
app.get('/', (req, res) => res.render('home'));

// /about (+ /support, /about-us) - Support Center mở ra từ đây (Sprint 7, Phần 1).
// Trang công khai: khách chưa đăng nhập vẫn xem được.
app.use(aboutPageRoutes);

// /support/feedback (Sprint 7, Phần 2) và /support/contact (Phần 3). Cả hai đều
// là trang CÔNG KHAI: khách gửi được, nên không có requireAuth ở đây - chống
// spam do service đảm nhiệm.
app.use(supportPageRoutes);

// /recipes/* được xử lý bởi recipePageRoutes -> controller -> service.
// Việc lọc bài premium / bản nháp diễn ra ở server trước khi render.
app.use(recipePageRoutes);

// /tips/* (chi tiết + form). Tips là module NHÚNG: danh sách của nó nằm trong
// trang /recipes chứ không có trang công khai riêng.
app.use(tipPageRoutes);

// /membership/* được xử lý bởi membershipRoutes (mount ở cuối file).

app.get('/contests', (req, res) => {
    res.render('contests/contests', { title: 'Contests Hub' });
});

// /contests/list, /contests/new, /contests/:id/edit VÀ /contests/detail/:id đều
// đi qua contestPageRoutes -> controller -> service (lọc bản nháp, cuộc thi bị
// khoá và kiểm tra quyền ở server TRƯỚC khi render).
//
// Trước đây /contests/detail/:id được render thẳng ở đây, không qua tầng nào,
// nên một cuộc thi đã bị khoá vẫn dựng ra trang đầy đủ với mọi nút bấm khi
// người dùng có sẵn đường dẫn trực tiếp.
app.use(contestPageRoutes);

/**
 * /faq và /faq/:id (Sprint 8, Phần 2) - FAQ Center.
 *
 * THAY THẾ trang tĩnh /contests/faq cũ. Trang đó là EJS viết cứng nội dung, chỉ
 * nói về Contest, và admin không sửa được gì nếu không đụng vào mã nguồn. Nay
 * FAQ là dữ liệu thật, phủ cả website, có tìm kiếm - phân loại - Helpful - hàng
 * chờ câu hỏi.
 *
 * Trang công khai: khách chưa đăng nhập vẫn phải đọc được, vì tìm thấy câu trả
 * lời TRƯỚC khi phải liên hệ hỗ trợ chính là điểm tồn tại của Help Center.
 */
app.use(faqPageRoutes);

// Đường dẫn cũ chuyển vĩnh viễn - liên kết đã lưu hoặc đã chia sẻ không được rơi
// vào 404. Lọc sẵn danh mục 'contests' để người dùng tới đúng thứ họ đang tìm.
app.get('/contests/faq', (req, res) => res.redirect(301, '/faq?category=contests'));

/**
 * /rules, /rules/website, /rules/recipes, /rules/contests (Sprint 8, Phần 1).
 *
 * THAY THẾ trang tĩnh /contests/rules cũ. Trang đó là EJS viết cứng nội dung nên
 * admin không sửa được gì nếu không đụng vào mã nguồn; năm mục của nó nay là dữ
 * liệu trong bảng `rules` (xem migration create-rules).
 *
 * Trang công khai: khách chưa đăng nhập vẫn phải đọc được luật, nên KHÔNG có
 * requireAuth ở đây.
 */
app.use(rulePageRoutes);

// Đường dẫn cũ chuyển vĩnh viễn sang nhóm tương ứng của module mới - liên kết
// người dùng đã lưu hoặc đã chia sẻ không được rơi vào 404.
app.get('/contests/rules', (req, res) => res.redirect(301, '/rules/contests'));

// /contests/winners (Hall of Fame công khai) đã chuyển sang contestPageRoutes
// -> hallOfFameController.renderPublicPage, để danh sách năm và hạng trong bộ
// lọc sinh từ dữ liệu thật thay vì ghi cứng trong view.

// --- B. Authentication & Session Routes ---
app.get('/logout', (req, res) => {
    res.clearCookie('token');
    res.redirect('/login');
});

app.get('/api/v1/auth/logout', (req, res) => {
    res.clearCookie('token');
    res.redirect('/login');
});

app.get('/login', requireGuest, (req, res) => res.render('auth/login'));
app.get('/register', requireGuest, (req, res) => res.render('auth/register'));

// --- C. Protected User Profile & Dashboard ---

app.get('/dashboard', requireAuth, (req, res) => res.render('dashboard'));

// --- D. Membership & Stripe Checkout Routes ---
// Toàn bộ luồng nằm trong routes/membership.routes.js -> controller -> service ->
// repository. Việc nâng cấp gói CHỈ xảy ra sau khi Stripe xác nhận đã thanh toán.
app.use(membershipRoutes);

// --- E. Role-Protected Pages ---
app.get('/vip-masterclass', authorize('vip'), (req, res) => {
    res.render('vip-masterclass');
});

// /admin/* được xử lý bởi adminRoutes -> admin.controller -> service.
// Không render trực tiếp ở đây nữa để khu Quản trị theo đúng mô hình MVC.
app.use(adminRoutes);

// ==========================================
// API ROUTES & ERROR HANDLERS
// ==========================================
app.get('/health', healthController.getHealth);

// MOUNT ROUTERS
app.use('/api/v1', v1Router);
if (apiRoutes) {
    app.use('/api', apiRoutes);
}
app.use(profileRoutes);

app.use(notFoundMiddleware);
app.use(errorMiddleware);

module.exports = app;