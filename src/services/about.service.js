// src/services/about.service.js
'use strict';

const mail = require('../config/mail');

/**
 * Support Center - About Us (Sprint 7, Phần 1).
 *
 * About Us là CỬA VÀO công khai duy nhất của Support Center: không có trang
 * "Support dashboard" nào đứng riêng bên ngoài nó. Vì vậy trang này vừa giới
 * thiệu website/doanh nghiệp, vừa là nơi phát ra hai lối đi Feedback và
 * Contact.
 *
 * VÌ SAO KHÔNG CÓ REPOSITORY / BẢNG DỮ LIỆU:
 * Nội dung ở đây là thông tin pháp lý - liên hệ của chính website, không phải
 * dữ liệu người dùng tạo ra: nó không được thêm/sửa/xoá qua giao diện, không
 * cần lọc, phân trang hay phân quyền. Dựng một bảng chỉ để chứa đúng một hàng
 * bất biến sẽ thêm migration, model và repository mà không đổi lại được gì.
 *
 * Thay vào đó mỗi giá trị có thể ghi đè bằng biến môi trường, nên khi đổi email
 * hỗ trợ hay địa chỉ lúc triển khai thì KHÔNG phải sửa mã nguồn. Nếu sau này
 * quản trị viên cần tự sửa nội dung này trong trang Website Settings, chỉ cần
 * thay thân các hàm dưới đây bằng lời gọi repository - controller và view
 * không phải đổi một dòng nào.
 */

// Đọc biến môi trường, tự bỏ chuỗi rỗng để tránh đưa giá trị trắng ra giao diện.
const env = (key, fallback) => {
    const value = process.env[key];
    return value !== undefined && String(value).trim() !== '' ? String(value).trim() : fallback;
};

/**
 * Biến thể dành cho liên kết mạng xã hội.
 *
 * Khác `env()` ở một điểm quan trọng: KHÔNG đặt biến và ĐẶT BẰNG RỖNG là hai ý
 * định khác nhau. Không đặt nghĩa là "dùng mặc định"; đặt bằng rỗng nghĩa là
 * "tắt kênh này đi". Nếu dùng chung `env()` thì đặt rỗng sẽ rơi về giá trị mặc
 * định và kênh vừa tắt lại hiện ra - không có cách nào gỡ một kênh khỏi trang
 * mà không phải sửa mã nguồn.
 */
const envLink = (key, fallback) => {
    const value = process.env[key];
    if (value === undefined) return fallback;
    return String(value).trim();
};

class AboutService {
    /**
     * Giới thiệu website - đoạn mở đầu của trang.
     */
    getIntroduction() {
        return {
            siteName: env('SITE_NAME', 'JamesThew'),
            tagline: env('SITE_TAGLINE', 'High-End Culinary'),
            headline: 'Authentic Cooking, Right From Your Kitchen',
            paragraphs: [
                'JamesThew is a culinary platform where recipes, kitchen tips, and cooking contests live under one roof. We carefully curate and test every recipe before publishing, ensuring that what you read is always what you can actually cook.',
                'From beginner cooks to seasoned chefs, every member finds their own path: explore free recipes, unlock Premium content, or enter culinary contests to compete with the community.'
            ]
        };
    }

    /**
     * Sứ mệnh / Tầm nhìn / Giá trị cốt lõi.
     */
    getMissionVision() {
        return {
            mission: 'Bring tested, reliable recipes closer to every kitchen using simple language and accessible ingredients.',
            vision: 'Become the most trusted online culinary community, where home cooks learn from each other rather than just passively reading.',
            values: [
                { title: 'Tested Before Published', description: 'Every recipe is thoroughly tested in a real kitchen before publication.' },
                { title: 'Community-Centric', description: 'Contests, votes, and the Hall of Fame are built and shaped by our members.' },
                { title: 'Transparency', description: 'Sponsored content is always clearly labeled; membership benefits are straightforward with no hidden fine print.' }
            ]
        };
    }

    /**
     * Thông tin doanh nghiệp cơ bản.
     */
    getBusinessInfo() {
        return {
            legalName: env('COMPANY_LEGAL_NAME', 'JAMESTHEW CULINARY COMPANY LIMITED'),
            tradingName: env('COMPANY_TRADING_NAME', 'JamesThew Culinary Studio'),
            registrationNumber: env('COMPANY_REGISTRATION_NO', '0316458792'),
            foundedYear: env('COMPANY_FOUNDED_YEAR', '2024'),
            address: env('COMPANY_ADDRESS', '227 Nguyen Van Cu Street, Ward 4, District 5, Ho Chi Minh City'),
            hotline: env('COMPANY_HOTLINE', '1900 6868'),
            businessHours: env('COMPANY_BUSINESS_HOURS', 'Monday - Friday, 09:00 - 18:00 (GMT+7)')
        };
    }

    /**
     * Email hỗ trợ - hiển thị ở About Us và dùng lại được ở các trang khác.
     */
    getSupportEmail() {
        // Giá trị dự phòng lấy từ config/mail - hộp thư hệ thống đã khai báo ở
        // đó. Nếu viết lại một địa chỉ khác tại đây thì trang About Us sẽ mời
        // người dùng gửi thư tới một hòm thư mà hệ thống không gửi đi từ đó.
        return env('SUPPORT_EMAIL', mail.SUPPORT_EMAIL);
    }

    /**
     * Liên kết mạng xã hội.
     *
     * Chỉ trả về những kênh THỰC SỰ có đường dẫn: nếu một kênh bị tắt bằng biến
     * môi trường rỗng thì nó biến mất khỏi giao diện, thay vì để lại một icon
     * bấm vào không đi đâu cả. View không phải tự lọc.
     */
    getSocialLinks() {
        const links = [
            { key: 'facebook', label: 'Facebook', url: envLink('SOCIAL_FACEBOOK', 'https://www.facebook.com/jamesthew') },
            { key: 'instagram', label: 'Instagram', url: envLink('SOCIAL_INSTAGRAM', 'https://www.instagram.com/jamesthew') },
            { key: 'youtube', label: 'YouTube', url: envLink('SOCIAL_YOUTUBE', 'https://www.youtube.com/@jamesthew') },
            { key: 'tiktok', label: 'TikTok', url: envLink('SOCIAL_TIKTOK', 'https://www.tiktok.com/@jamesthew') },
            // Chưa mở kênh này - để rỗng nên nó không xuất hiện trên trang.
            { key: 'pinterest', label: 'Pinterest', url: envLink('SOCIAL_PINTEREST', '') }
        ];
        return links.filter(link => !!link.url);
    }

    /**
     * Hai thẻ chức năng của Support Center.
     *
     * Đây là chỗ DUY NHẤT khai báo hai lối đi đó, nên khi Feedback (Phần 2) và
     * Contact (Phần 3) hoàn thiện thì không phải đi dò lại trong markup.
     * Hai đường dẫn được đặt đúng vị trí cuối cùng của chúng ngay từ bây giờ.
     */
    getSupportCards() {
        return [
            {
                key: 'feedback',
                title: 'Feedback',
                href: '/support/feedback',
                summary: 'Rate your experience, report bugs, or share feedback regarding the interface, recipes, contests, and membership plans.',
                cta: 'Send Feedback'
            },
            {
                key: 'contact',
                title: 'Contact Us',
                href: '/support/contact',
                summary: 'Contact us regarding partnerships, billing, or any inquiry requiring direct assistance from our support team.',
                cta: 'Contact Support'
            }
        ];
    }

    /**
     * Toàn bộ dữ liệu trang About Us.
     * Controller chỉ việc render kết quả này - không ghép, không lọc thêm.
     */
    getAboutPage() {
        return {
            introduction: this.getIntroduction(),
            missionVision: this.getMissionVision(),
            business: this.getBusinessInfo(),
            supportEmail: this.getSupportEmail(),
            socialLinks: this.getSocialLinks(),
            supportCards: this.getSupportCards()
        };
    }
}

module.exports = new AboutService();