// src/controllers/stripe.controller.js
const membershipService = require('../services/membership.service');

/**
 * POST /api/v1/stripe/create-checkout-session
 * Trả về URL Stripe Checkout thật. Giá được tính ở server từ membership_plans,
 * client không gửi lên số tiền nào cả.
 */
const createCheckoutSession = async (req, res, next) => {
    try {
        const { session, plan, billingPeriods } = await membershipService.createCheckoutSession({
            user: req.user || res.locals.user,
            planId: req.body.plan_id,
            planName: req.body.plan,
            periods: req.body.periods || req.body.mult,
            baseUrl: `${req.protocol}://${req.get('host')}`
        });

        res.status(200).json({
            success: true,
            checkoutUrl: session.url,
            sessionId: session.id,
            plan: { id: plan.id, name: plan.name, price: plan.price },
            billingPeriods
        });
    } catch (error) {
        if (error.status && error.status < 500) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        console.error('stripe.controller.createCheckoutSession error:', error);
        next(error);
    }
};

/**
 * POST /api/v1/stripe/webhook
 * Nguồn kích hoạt chính: chạy cả khi user đóng tab trước lúc Stripe redirect về.
 * Cần req.body ở dạng Buffer thô để verify chữ ký -> route này phải được mount
 * TRƯỚC express.json() trong app.js.
 */
const handleWebhook = async (req, res) => {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
        console.warn('[stripe] STRIPE_WEBHOOK_SECRET chưa được cấu hình - bỏ qua webhook.');
        return res.status(503).send('Webhook not configured.');
    }
    if (!process.env.STRIPE_SECRET_KEY) {
        return res.status(503).send('Payment gateway not configured.');
    }

    const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
    let event;
    try {
        event = stripe.webhooks.constructEvent(
            req.body,
            req.headers['stripe-signature'],
            webhookSecret
        );
    } catch (error) {
        console.error('[stripe] Webhook signature verification failed:', error.message);
        return res.status(400).send(`Webhook Error: ${error.message}`);
    }

    try {
        switch (event.type) {
            case 'checkout.session.completed':
            case 'checkout.session.async_payment_succeeded': {
                const session = event.data.object;
                if (session.payment_status === 'paid') {
                    // activateFromSession idempotent theo stripe_session_id nên
                    // Stripe gửi lại event bao nhiêu lần cũng chỉ có 1 subscription.
                    const { created } = await membershipService.activateFromSession(session.id);
                    console.info(`[stripe] ${event.type} ${session.id} -> ${created ? 'activated' : 'already handled'}`);
                }
                break;
            }
            case 'checkout.session.expired':
            case 'checkout.session.async_payment_failed':
                // Không có subscription nào được tạo khi chưa thanh toán thành công,
                // nên user giữ nguyên gói hiện tại. Chỉ ghi log để đối soát.
                console.info(`[stripe] ${event.type} for session ${event.data.object.id} - no subscription created.`);
                break;
            default:
                break;
        }
        return res.status(200).json({ received: true });
    } catch (error) {
        console.error(`[stripe] Failed handling ${event.type}:`, error.message);
        // Trả 500 để Stripe thử lại event này.
        return res.status(500).send('Webhook handler failed.');
    }
};

module.exports = { createCheckoutSession, handleWebhook };
