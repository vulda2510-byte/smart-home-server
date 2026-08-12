// src/controllers/about.controller.js
'use strict';
const aboutService = require('../services/about.service');

/**
 * About Us - cửa vào công khai của Support Center (Sprint 7, Phần 1).
 *
 * Controller KHÔNG chứa quy tắc nghiệp vụ: nó không biết trang có mấy thẻ, kênh
 * mạng xã hội nào đang bật hay email hỗ trợ lấy từ đâu. Toàn bộ nằm ở
 * about.service. Ở đây chỉ có: nhận request -> gọi service -> render.
 */
class AboutController {
    /**
     * GET /about - trang công khai, khách chưa đăng nhập vẫn xem được.
     */
    async renderAboutPage(req, res, next) {
        try {
            const page = aboutService.getAboutPage();

            return res.render('about', {
                ...page,
                title: 'About Us - James Thew'
            });
        } catch (error) {
            console.error('about.controller.renderAboutPage error:', error);
            return next(error);
        }
    }
}

module.exports = new AboutController();
