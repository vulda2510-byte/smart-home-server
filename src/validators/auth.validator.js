// src/validators/auth.validator.js
const validateLogin = (req, res, next) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({
            success: false,
            message: 'Vui lòng cung cấp đầy đủ email và mật khẩu'
        });
    }
    next();
};

module.exports = {
    validateLogin
};
