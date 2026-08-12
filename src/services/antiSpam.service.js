'use strict';

const crypto = require('crypto');
const settingService = require('./setting.service');

/**
 * ==================================================================
 * CHỐNG SPAM - dùng chung cho mọi biểu mẫu công khai
 * ==================================================================
 *
 * Ba lớp chặn, giống hệt bản đã chạy ở Feedback (Sprint 7 Phần 2) và Contact
 * (Phần 3):
 *   1. Bẫy mật (honeypot)  - trường ẩn mà người thật không bao giờ điền.
 *   2. Thử thách số học    - CHỈ áp dụng cho khách; thành viên đã có danh tính.
 *   3. Hạn mức theo ngày   - đếm theo IP với khách, theo tài khoản với thành viên.
 *
 * VÌ SAO TÁCH RA Ở SPRINT 8 PHẦN 2:
 * Feedback và Contact đang giữ HAI bản sao gần như y hệt của đoạn này. FAQ
 * Question Queue là nơi thứ BA cần đúng cơ chế đó, và đề bài nói rõ "Reuse
 * anti-spam from Support Center" kèm "No duplicate logic". Chép thêm lần nữa sẽ
 * thành ba chỗ phải sửa mỗi khi đổi một quy tắc chống spam.
 *
 * Thử thách là một phép cộng do server sinh và TỰ KÝ: đáp án nằm ngay trong
 * token, được HMAC bằng JWT_SECRET nên client không sửa được. Không lưu vào bảng
 * nào và không cần session - đây cũng là lý do dự án không có bảng captcha.
 *
 * Service này KHÔNG biết module nào đang gọi nó: số đếm được truyền vào dưới
 * dạng hàm, nên nó không phải import repository của ai và không tạo phụ thuộc
 * vòng.
 */

// Mac dinh du phong - nguon that su la support.captcha_ttl_seconds (Sprint 9
// Part 4), dieu chinh duoc tai /admin/website-settings.
const DEFAULT_CAPTCHA_TTL_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

class AntiSpamService {
  get DAY_MS() { return DAY_MS; }

  // Dung chung DUNG MOT khoa voi JWT (security.jwt_secret, uu tien
  // JWT_SECRET tu env) - truoc Part 4 day la ba ban sao rieng cua cung mot
  // fallback literal ('your_fallback_secret') o antiSpam/app.js/auth.controller.
  async captchaSecret() {
    return (await settingService.get('security.jwt_secret')) || 'your_fallback_secret';
  }

  async signCaptcha(answer, expiresAt) {
    return crypto.createHmac('sha256', await this.captchaSecret())
      .update(`${answer}.${expiresAt}`)
      .digest('hex');
  }

  /**
   * Sinh một thử thách số học.
   * Trả về câu hỏi để hiển thị và một token tự chứa đáp án đã ký.
   */
  async issueCaptcha() {
    const ttlMs = (await settingService.getInteger('support.captcha_ttl_seconds')) * 1000
      || DEFAULT_CAPTCHA_TTL_MS;
    const a = crypto.randomInt(1, 10);
    const b = crypto.randomInt(1, 10);
    const answer = a + b;
    const expiresAt = Date.now() + ttlMs;

    return {
      question: `What is ${a} + ${b}?`,
      token: Buffer.from(
        `${answer}.${expiresAt}.${await this.signCaptcha(answer, expiresAt)}`
      ).toString('base64url'),
      expiresIn: Math.floor(ttlMs / 1000)
    };
  }

  /**
   * Kiểm tra đáp án. Trả về true/false, không ném lỗi - nơi gọi quyết định thông
   * điệp hiển thị.
   */
  async verifyCaptcha(token, answer) {
    if (!token || answer === undefined || answer === null || answer === '') return false;
    try {
      const parts = Buffer.from(String(token), 'base64url').toString('utf8').split('.');
      if (parts.length !== 3) return false;

      const [expected, expiresAt, signature] = parts;
      if (Number(expiresAt) < Date.now()) return false;

      // So sánh chữ ký theo thời gian hằng để không rò rỉ thông tin qua thời gian đáp.
      const good = Buffer.from(await this.signCaptcha(expected, expiresAt));
      const given = Buffer.from(String(signature));
      if (good.length !== given.length || !crypto.timingSafeEqual(good, given)) return false;

      return String(expected) === String(answer).trim();
    } catch (_) {
      return false;
    }
  }

  /**
   * Ba lớp chặn, chạy TRƯỚC khi ghi bất cứ thứ gì.
   *
   * `countByIpSince` / `countByUserSince` do module gọi truyền vào - mỗi module
   * đếm trên bảng của chính nó. Hạn mức cũng vậy: Feedback rộng tay hơn Contact
   * vì một góp ý không tạo ra việc phải xử lý, còn một phiếu liên hệ thì có.
   *
   * `noun` chỉ dùng để soạn câu thông báo ("feedback submissions", "contact
   * requests", "questions") - không ảnh hưởng tới quy tắc nào.
   */
  async assertNotSpam({
    access,
    ipAddress,
    honeypot,
    captchaToken,
    captchaAnswer,
    guestMaxPerDay,
    memberMaxPerDay,
    countByIpSince,
    countByUserSince,
    noun = 'submissions'
  }) {
    // 1. Bẫy mật: trường ẩn mà người thật không bao giờ điền.
    if (honeypot !== undefined && String(honeypot).trim() !== '') {
      const error = new Error('Your submission could not be accepted.');
      error.status = 400;
      throw error;
    }

    const isGuest = !access || !access.userId;

    // 2. Thử thách - CHỈ áp dụng cho khách. Thành viên đã đăng nhập nên danh tính
    //    của họ chính là thứ ràng buộc trách nhiệm.
    if (isGuest && !(await this.verifyCaptcha(captchaToken, captchaAnswer))) {
      const error = new Error('The anti-spam answer is incorrect or has expired. Please try again.');
      error.status = 400;
      throw error;
    }

    // 3. Hạn mức theo ngày. Đếm thẳng trên bảng của module chứ không dùng bảng
    //    daily_limits: bảng đó khoá theo user_id nên không đếm được KHÁCH - mà
    //    khách mới đúng là nguồn spam cần chặn.
    const since = new Date(Date.now() - DAY_MS);

    if (isGuest) {
      const sent = typeof countByIpSince === 'function'
        ? await countByIpSince(ipAddress, since)
        : 0;
      if (sent >= guestMaxPerDay) {
        const error = new Error(
          `You have reached the limit of ${guestMaxPerDay} ${noun} per day. Please try again tomorrow.`
        );
        error.status = 429;
        throw error;
      }
      return;
    }

    const sent = typeof countByUserSince === 'function'
      ? await countByUserSince(access.userId, since)
      : 0;
    if (sent >= memberMaxPerDay) {
      const error = new Error(
        `You have reached the limit of ${memberMaxPerDay} ${noun} per day. Please try again tomorrow.`
      );
      error.status = 429;
      throw error;
    }
  }

  /**
   * Suy trình duyệt / hệ điều hành / loại thiết bị từ User-Agent.
   *
   * Đủ dùng để lần lỗi và KHÔNG kéo thêm thư viện nào vào dự án. Chuỗi gốc vẫn
   * được lưu nguyên ở user_agent, nên khi cần chính xác hơn thì dữ liệu vẫn còn.
   */
  parseUserAgent(userAgent = '') {
    const ua = String(userAgent || '');

    let browser = 'Unknown';
    if (/Edg\//i.test(ua)) browser = 'Edge';
    else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
    else if (/Chrome\//i.test(ua)) browser = 'Chrome';
    else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
    else if (/Firefox\//i.test(ua)) browser = 'Firefox';

    let platform = 'Unknown';
    if (/Windows/i.test(ua)) platform = 'Windows';
    else if (/Android/i.test(ua)) platform = 'Android';
    else if (/iPhone|iPad|iPod/i.test(ua)) platform = 'iOS';
    else if (/Mac OS X/i.test(ua)) platform = 'macOS';
    else if (/Linux/i.test(ua)) platform = 'Linux';

    let deviceType = 'Desktop';
    if (/iPad|Tablet/i.test(ua)) deviceType = 'Tablet';
    else if (/Mobi|iPhone|Android.*Mobile/i.test(ua)) deviceType = 'Mobile';

    return { browser, platform, deviceType };
  }
}

module.exports = new AntiSpamService();
