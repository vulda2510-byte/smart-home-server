const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Thư mục gốc chứa mọi tệp người dùng tải lên.
// (src/middlewares -> src -> project root -> public/uploads, chỉ 2 cấp, không phải 3)
const UPLOAD_ROOT = path.join(__dirname, '../../public/uploads');

// Chỉ nhận tệp ảnh - dùng chung cho MỌI luồng tải lên của site.
const fileFilter = (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
        cb(null, true);
    } else {
        cb(new Error('Chỉ chấp nhận tệp hình ảnh!'), false);
    }
};

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

/**
 * Dựng một multer instance ghi vào public/uploads/<folder>.
 *
 * Trước đây chỉ có luồng avatar nên cấu hình storage được viết thẳng trong
 * file. Tips cũng cần tải ảnh, nên phần dùng chung (thư mục gốc, bộ lọc định
 * dạng, giới hạn dung lượng) được gom vào đây thay vì tạo bản triển khai thứ
 * hai - luồng lưu trữ vẫn y nguyên: multer.diskStorage -> public/uploads.
 *
 * @param {string} folder      thư mục con trong public/uploads
 * @param {Function} nameFor   (req, file) => tên tệp sẽ ghi xuống đĩa
 */
const buildUploader = (folder, nameFor) => {
    const uploadDir = path.join(UPLOAD_ROOT, folder);
    if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
    }

    const storage = multer.diskStorage({
        destination: (req, file, cb) => cb(null, uploadDir),
        filename: (req, file, cb) => cb(null, nameFor(req, file))
    });

    return multer({ storage, fileFilter, limits: { fileSize: MAX_FILE_SIZE } });
};

const randomSuffix = () => `${Date.now()}-${Math.round(Math.random() * 1E9)}`;

// Phần mở rộng theo mimetype, dùng khi tên tệp gốc KHÔNG có đuôi.
const EXT_BY_MIME = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/avif': '.avif',
    'image/svg+xml': '.svg',
    'image/bmp': '.bmp'
};

/**
 * Đuôi tệp an toàn để ghi xuống đĩa.
 *
 * Bắt buộc phải có đuôi: express.static suy ra Content-Type từ đuôi tệp, nên
 * tệp không đuôi sẽ được trả về là application/octet-stream và thẻ <img> không
 * hiển thị được. Người dùng tải ảnh chụp từ điện thoại thường không có đuôi.
 */
const safeExtension = (file) => {
    const raw = path.extname(file.originalname || '').toLowerCase();
    // Chỉ chấp nhận đuôi chữ-số ngắn; còn lại suy ra từ mimetype.
    if (/^\.[a-z0-9]{2,5}$/.test(raw)) return raw;
    return EXT_BY_MIME[file.mimetype] || '.img';
};

/**
 * Bọc upload.single() để trả lỗi JSON (quá dung lượng, sai định dạng...) thay vì
 * để lỗi rơi xuống errorMiddleware mặc định (thường trả HTML).
 */
const singleFileHandler = (uploader, field, failMessage) => (req, res, next) => {
    uploader.single(field)(req, res, (err) => {
        if (err instanceof multer.MulterError) {
            return res.status(400).json({ success: false, message: `Upload error: ${err.message}` });
        }
        if (err) {
            return res.status(400).json({ success: false, message: err.message || failMessage });
        }
        next();
    });
};

// --- Luồng avatar (đã có từ trước, giữ nguyên đường dẫn và quy tắc đặt tên) ---
// Tên tệp gắn với user id nên ảnh mới GHI ĐÈ ảnh cũ: mỗi user chỉ có một avatar.
const upload = buildUploader('avatars', (req, file) =>
    `avatar-${req.user ? req.user.id : randomSuffix()}${safeExtension(file)}`
);
const uploadAvatarSingle = singleFileHandler(upload, 'avatar', 'Avatar upload failed.');

/**
 * --- Luồng ảnh Tip ---
 * Ngược với avatar: một người có nhiều tip, mỗi tip một ảnh, nên tên tệp phải
 * là duy nhất để lần tải sau không ghi đè ảnh của tip trước.
 */
const tipImageUploader = buildUploader('tips', (req, file) =>
    `tip-${randomSuffix()}${safeExtension(file)}`
);
const uploadTipImageSingle = singleFileHandler(
    tipImageUploader, 'image', 'Tip image upload failed.'
);

// --- Luồng ảnh Contest ---
// Cùng quy tắc với ảnh Tip (tên tệp duy nhất, không ghi đè), chỉ khác thư mục.
const contestImageUploader = buildUploader('contests', (req, file) =>
    `contest-${randomSuffix()}${safeExtension(file)}`
);
const uploadContestImageSingle = singleFileHandler(
    contestImageUploader, 'image', 'Contest image upload failed.'
);

// --- Luồng ảnh bài dự thi (Contest Entries) ---
// Cùng quy tắc với ảnh Tip/Contest, chỉ khác thư mục.
const contestEntryImageUploader = buildUploader('contest-entries', (req, file) =>
    `entry-${randomSuffix()}${safeExtension(file)}`
);
const uploadContestEntryImageSingle = singleFileHandler(
    contestEntryImageUploader, 'image', 'Entry image upload failed.'
);

module.exports = upload;
module.exports.uploadAvatarSingle = uploadAvatarSingle;
module.exports.uploadTipImageSingle = uploadTipImageSingle;
module.exports.uploadContestImageSingle = uploadContestImageSingle;
module.exports.uploadContestEntryImageSingle = uploadContestEntryImageSingle;
module.exports.buildUploader = buildUploader;
