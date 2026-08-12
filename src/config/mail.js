// src/config/mail.js
'use strict';

const logger = require('./logger');
const settingService = require('../services/setting.service');

/**
 * HỘP THƯ HỆ THỐNG - MỘT hằng số duy nhất cho toàn site.
 *
 * Mọi email do hệ thống gửi đều lấy người gửi từ đây. Không service nào được
 * viết lại chuỗi 'jtsupport@gmail.com' - đổi địa chỉ chỉ sửa đúng một chỗ
 * (hoặc đặt SUPPORT_EMAIL trong .env mà không phải chạm vào mã nguồn).
 */
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || 'jtsupport@gmail.com';

// Tên hiển thị đi kèm địa chỉ trên, cũng khai báo một chỗ.
const SUPPORT_NAME = process.env.SUPPORT_NAME || 'James Thew Support';

/**
 * ĐIỂM NỐI GỬI THƯ.
 *
 * Dự án chưa cấu hình SMTP và Sprint 6 KHÔNG bao gồm Email Scheduler /
 * Newsletter, nên transport mặc định chỉ GHI NHẬN thư sẽ gửi (ghi log + trả về
 * bản ghi để service lưu mốc email_sent_at).
 *
 * Khi cắm SMTP thật, chỉ cần thay thân hàm `send` - toàn bộ tầng service không
 * phải sửa một dòng nào vì nó luôn gọi qua đây.
 */
async function send({ to, subject, text }) {
    // Sprint 9 Part 4: nguoi gui thuc te doc tu Control Center
    // (email.sender_name / email.sender_address) - hai hang so SUPPORT_NAME /
    // SUPPORT_EMAIL o tren chi con la gia tri du phong an toan neu chua doc
    // duoc setting (vd luc app moi khoi dong).
    const emailSettings = await settingService.getEmailSettings();
    const message = {
        from: `${emailSettings.senderName || SUPPORT_NAME} <${emailSettings.senderAddress || SUPPORT_EMAIL}>`,
        to,
        subject,
        text
    };

    if (logger && typeof logger.info === 'function') {
        logger.info(`[mail] ${message.from} -> ${to} :: ${subject}`);
    }

    return { accepted: true, ...message, sentAt: new Date() };
}

module.exports = { SUPPORT_EMAIL, SUPPORT_NAME, send };
