// src/routes/v1/stripe.route.js
const express = require('express');
const router = express.Router();
const stripeController = require('../../controllers/stripe.controller');
const { requireAuthApi } = require('../../middlewares/auth.middleware');
const {
    createCheckoutSessionRules,
    handleValidation
} = require('../../validators/membership.validator');

// Chỉ user đã đăng nhập mới tạo được phiên thanh toán.
// requireAuthApi trả 401 JSON thay vì redirect HTML (client gọi bằng fetch).
router.post(
    '/create-checkout-session',
    requireAuthApi,
    createCheckoutSessionRules,
    handleValidation,
    stripeController.createCheckoutSession
);

// Lưu ý: POST /api/v1/stripe/webhook được mount riêng trong app.js với
// express.raw() vì cần body thô để verify chữ ký Stripe.

module.exports = router;
