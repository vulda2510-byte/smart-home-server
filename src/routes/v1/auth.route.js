// src/routes/v1/auth.route.js
const express = require('express');
const authController = require('../../controllers/auth.controller');
const { validateLogin } = require('../../validators/auth.validator');

const router = express.Router();

router.post('/login', validateLogin, authController.login);
router.post('/register', authController.register);
router.post('/logout', authController.logout);
router.get('/profile', authController.getProfile);

module.exports = router;