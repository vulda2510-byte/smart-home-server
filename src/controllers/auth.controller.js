// src/controllers/auth.controller.js
const authService = require('../services/auth.service');

const login = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        const { token, maxAge } = await authService.login({ email, password });

        // SET COOKIE ĐỂ SERVER ĐỌC ĐƯỢC CHO EJS
        res.cookie('token', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            maxAge
        });

        // Trả về kết quả cho file login.js ở frontend
        return res.status(200).json({
            success: true,
            message: 'Login successful',
            token: token // Nếu frontend muốn lưu localStorage dự phòng
        });

    } catch (error) {
        if (error.status === 401) {
            return res.status(401).json({
                success: false,
                message: error.message
            });
        }
        next(error);
    }
};

const register = async (req, res, next) => {
    try {
        const result = await authService.register(req.body);
        res.status(201).json({
            success: true,
            message: result.message
        });
    } catch (error) {
        next(error);
    }
};

const logout = async (req, res, next) => {
    try {
        // Xóa cookie chứa token
        res.clearCookie('token');

        // Trả về JSON nếu gọi qua fetch, hoặc redirect nếu gọi trực tiếp
        if (req.xhr || req.headers.accept.indexOf('json') > -1) {
            return res.status(200).json({ success: true, message: 'Logged out' });
        }
        res.redirect('/');
    } catch (error) {
        next(error);
    }
};

const getProfile = async (req, res, next) => {
    try {
        const result = await authService.getProfile();
        res.status(200).json({
            success: true,
            message: result.message
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    login,
    register,
    logout,
    getProfile
};
