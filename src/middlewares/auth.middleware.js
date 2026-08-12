// src/middlewares/auth.middleware.js
const { User } = require('../models');

// Khoá lưu bản ghi User đã đọc từ DB trong vòng đời MỘT request.
const AUTH_USER_CACHE = Symbol('authUser');

/**
 * Đọc User hiện tại từ DB ĐÚNG MỘT LẦN cho mỗi request.
 *
 * Trước đây mỗi middleware tự gọi User.findByPk() nên một request đi qua
 * requireAuth + attachRecipeAccess phải truy vấn cùng một hàng users hai lần,
 * và hai nơi có thể nhìn thấy hai bản dữ liệu khác nhau.
 *
 * Kết quả (kể cả `null`) được ghi nhớ trên chính đối tượng req, nên gọi lại bao
 * nhiêu lần cũng chỉ tốn một truy vấn.
 *
 * @returns {Promise<Object|null>} instance Sequelize của User, hoặc null nếu
 *          chưa đăng nhập / tài khoản không còn tồn tại.
 */
const resolveAuthUser = async (req, res) => {
    if (Object.prototype.hasOwnProperty.call(req, AUTH_USER_CACHE)) {
        return req[AUTH_USER_CACHE];
    }

    const sessionUser = res.locals.user;
    let dbUser = null;

    if (sessionUser && sessionUser.id) {
        dbUser = await User.findByPk(sessionUser.id);
    }

    // Token hợp lệ nhưng user đã bị xoá -> dọn cookie ngay tại đây để mọi
    // middleware phía sau nhìn thấy cùng một trạng thái "chưa đăng nhập".
    if (sessionUser && !dbUser) {
        res.clearCookie('token');
        res.locals.user = null;
    }

    req[AUTH_USER_CACHE] = dbUser;
    return dbUser;
};

// Đồng bộ dữ liệu User mới nhất sang res.locals (cho View) và req.user.
const applyAuthUser = (req, res, dbUser) => {
    res.locals.user = dbUser.toJSON();
    req.user = res.locals.user;
};

// 1. Yêu cầu đăng nhập & Tự động làm mới dữ liệu User từ DB
const requireAuth = async (req, res, next) => {
    try {
        const dbUser = await resolveAuthUser(req, res);
        if (!dbUser) {
            return res.redirect('/login');
        }

        applyAuthUser(req, res, dbUser);
        next();
    } catch (error) {
        console.error('Lỗi kiểm tra xác thực (requireAuth):', error);
        next(error);
    }
};

// 1b. Bản JSON cho API routes: trả 401 JSON thay vì redirect sang /login
// (requireAuth ném 302 HTML ngay cả cho request fetch(), khiến `await res.json()` phía client bị lỗi)
const requireAuthApi = async (req, res, next) => {
    try {
        const dbUser = await resolveAuthUser(req, res);
        if (!dbUser) {
            return res.status(401).json({ success: false, message: 'Not signed in.' });
        }

        applyAuthUser(req, res, dbUser);
        next();
    } catch (error) {
        console.error('Lỗi kiểm tra xác thực (requireAuthApi):', error);
        res.status(500).json({ success: false, message: 'Authentication check failed.' });
    }
};

// 2. Yêu cầu chưa đăng nhập (Dành cho trang Login / Register)
const requireGuest = (req, res, next) => {
    if (res.locals.user) {
        return res.redirect('/');
    }
    next();
};

// 3. Phân quyền theo gói thành viên (Free, Premium, VIP) hoặc role hệ thống (Admin).
//
// Quyền lợi được quyết định bởi membershipService.resolveMembership() - tức là
// bảng user_subscriptions - CHỨ KHÔNG PHẢI users.role. Nhờ vậy subscription hết
// hạn sẽ mất quyền ngay lập tức, và trang Profile / Sidebar / middleware này
// luôn đọc cùng một nguồn dữ liệu.
const authorize = (...allowed) => {
    return async (req, res, next) => {
        try {
            // authorize() được gắn cả trên route TRANG (render EJS, vd '/admin')
            // lẫn route API JSON (vd '/api/v1/settings', '/api/v1/contests/:id/ban').
            // Trước đây mọi từ chối đều render()/redirect() HTML kể cả cho API,
            // khiến client gọi fetch()/await res.json() bị lỗi parse - đúng lý do
            // requireAuthApi từng được tách ra khỏi requireAuth (xem comment ở trên).
            const isApiRequest = req.originalUrl.startsWith('/api/');

            const dbUser = await resolveAuthUser(req, res);
            if (!dbUser) {
                if (isApiRequest) {
                    return res.status(401).json({ success: false, message: 'Not signed in.' });
                }
                return res.redirect('/login');
            }

            applyAuthUser(req, res, dbUser);

            // Admin là role hệ thống, không phải gói mua được -> vẫn đọc từ users.role.
            if (dbUser.role === 'admin') {
                return next();
            }

            // require lazy để tránh vòng lặp import giữa middleware và service.
            const membershipService = require('../services/membership.service');
            const membership = await membershipService.resolveMembership(dbUser.id, {
                currentRole: dbUser.role
            });
            res.locals.membership = membership;
            req.membership = membership;

            if (allowed.map(r => String(r).toLowerCase()).includes(membership.planKey)) {
                return next();
            }

            if (isApiRequest) {
                return res.status(403).json({
                    success: false,
                    message: 'Bạn cần nâng cấp gói tài khoản để truy cập nội dung này!'
                });
            }

            return res.status(403).render('error', {
                title: 'Access Denied - James Thew',
                message: 'Bạn cần nâng cấp gói tài khoản để truy cập nội dung này!'
            });

        } catch (error) {
            console.error('Lỗi khi kiểm tra phân quyền (authorize):', error);
            next(error);
        }
    };
};

// Biến protectView thành alias (tên gọi khác) của requireAuth để giữ tính tương thích nếu đã import ở nơi khác
const protectView = requireAuth;

module.exports = {
    resolveAuthUser, // dùng chung để mỗi request chỉ đọc bảng users một lần
    requireAuth,
    requireAuthApi,
    requireGuest,
    authorize,
    protectView
};