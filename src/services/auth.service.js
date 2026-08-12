// src/services/auth.service.js
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const authRepository = require('../repositories/auth.repository');
const settingService = require('./setting.service');

const DEFAULT_BCRYPT_ROUNDS = 10;
const DEFAULT_PASSWORD_MIN_LENGTH = 8;

function httpError(message, status) {
    const error = new Error(message);
    error.status = status;
    return error;
}

const getUserByEmail = async (email) => {
    return authRepository.findUserForLogin(email);
};

const register = async (userData) => {
    const { email, password, username } = userData;

    if (!email || !password) {
        throw httpError('Vui lòng cung cấp đầy đủ email và mật khẩu', 400);
    }

    const passwordMinLength = (await settingService.getInteger('security.password_min_length')) || DEFAULT_PASSWORD_MIN_LENGTH;
    if (password.length < passwordMinLength) {
        throw httpError(`Password must be at least ${passwordMinLength} characters long.`, 400);
    }

    // 1. Kiểm tra email đã tồn tại chưa
    const existingUser = await authRepository.findUserForLogin(email);
    if (existingUser) {
        throw httpError('Email này đã được sử dụng.', 400);
    }

    // 2. Hash mật khẩu
    const bcryptRounds = (await settingService.getInteger('security.bcrypt_rounds')) || DEFAULT_BCRYPT_ROUNDS;
    const salt = await bcrypt.genSalt(bcryptRounds);
    const hashedPassword = await bcrypt.hash(password, salt);

    // 3. Lưu vào Database (Chỉ chèn các cột thực sự có trong bảng users)
    const newUser = await authRepository.createUser({
        email,
        password_hash: hashedPassword,
        username: username || email.split('@')[0],
        account_status: 'active'
    });

    return {
        message: 'Đăng ký tài khoản thành công!',
        user: {
            id: newUser.id,
            email: newUser.email,
            username: newUser.username
        }
    };
};

const login = async ({ email, password }) => {
    // 1. Tìm user trong Database
    const user = await authRepository.findUserForLogin(email);
    if (!user) {
        throw httpError('Email hoặc mật khẩu không chính xác', 401);
    }

    // 2. Kiểm tra mật khẩu có khớp không
    const isPasswordMatch = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordMatch) {
        throw httpError('Email hoặc mật khẩu không chính xác', 401);
    }

    // 3. TẠO JWT TOKEN (Bắt buộc dùng chung một Secret key với app.js)
    const secretKey = (await settingService.get('security.jwt_secret')) || 'your_fallback_secret';
    const jwtExpiration = (await settingService.getString('security.jwt_expiration')) || '1d';

    const token = jwt.sign(
        {
            id: user.id,
            username: user.username,
            email: user.email,
            role: user.role || 'free',
            firstName: user.firstName,
            lastName: user.lastName
        },
        secretKey,
        { expiresIn: jwtExpiration }
    );

    // maxAge lay tu chinh `exp` cua token vua ky (decode lai, khong tu
    // parse chuoi jwtExpiration) de cookie va token LUON het han cung luc,
    // ke ca khi admin doi security.jwt_expiration sang gia tri khac '1d'.
    const decodedForExpiry = jwt.decode(token);
    const maxAge = decodedForExpiry && decodedForExpiry.exp
        ? Math.max(0, decodedForExpiry.exp * 1000 - Date.now())
        : 24 * 60 * 60 * 1000; // 1 ngày - du phong neu vi ly do gi decode that bai

    return { token, maxAge };
};

const logout = async () => {
    return { message: "Logout endpoint ready" };
};

const getProfile = async (userId) => {
    return { message: "Profile endpoint ready" };
};

module.exports = {
    login,
    register,
    logout,
    getUserByEmail,
    getProfile
};
