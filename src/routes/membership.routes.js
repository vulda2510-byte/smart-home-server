// src/routes/membership.routes.js
const express = require('express');
const membershipController = require('../controllers/membership.controller');
const { requireAuth } = require('../middlewares/auth.middleware');
const {
    createCheckoutSessionRules,
    successRules,
    handleValidation
} = require('../validators/membership.validator');

const router = express.Router();

router.get('/membership', membershipController.getPlans);
router.get('/membership/checkout', requireAuth, membershipController.getCheckout);
router.post(
    '/membership/create-checkout-session',
    requireAuth,
    createCheckoutSessionRules,
    handleValidation,
    membershipController.postCheckoutSession
);
router.get(
    '/membership/success',
    requireAuth,
    successRules,
    handleValidation,
    membershipController.getSuccess
);
router.get('/membership/cancel', requireAuth, membershipController.getCancel);

module.exports = router;
