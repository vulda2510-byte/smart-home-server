// src/routes/tip.routes.js
// Route cho các TRANG (render EJS) của module Tips.
// API JSON nằm ở routes/v1/tip.routes.js.
//
// LƯU Ý VỀ KIẾN TRÚC: Tips là module NHÚNG - danh sách của nó nằm trong trang
// /recipes, nên ở đây KHÔNG có route '/tips'. Chỉ có trang chi tiết và form,
// đúng như module Recipes (route trang + route form, danh sách do JS gọi API).
const express = require('express');
const tipController = require('../controllers/tip.controller');
const { attachTipAccess } = require('../middlewares/tipAccess.middleware');
const { requireAuth } = require('../middlewares/auth.middleware');

const router = express.Router();

// Ai vào /tips cũng được đưa về đúng nơi section Tips đang sống.
router.get('/tips', (req, res) => res.redirect('/recipes#cooking-tips'));

// Form Tạo phải đứng TRƯỚC '/tips/:id', nếu không '/tips/new' sẽ bị hiểu là
// xem chi tiết tip có id = 'new'.
router.get('/tips/new', requireAuth, attachTipAccess, tipController.renderCreateForm);
router.get('/tips/:id/edit', requireAuth, attachTipAccess, tipController.renderEditForm);

// '/tips/detail/:id' phải khai báo trước '/tips/:id', nếu không route động sẽ
// khớp trước với id = 'detail'.
router.get('/tips/detail/:id', attachTipAccess, tipController.renderDetail);
router.get('/tips/:id', attachTipAccess, tipController.renderDetail);

module.exports = router;
