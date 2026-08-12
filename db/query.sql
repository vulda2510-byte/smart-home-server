-- =============================================================================
--  JamesThew - DỮ LIỆU MẪU (SEED)
-- =============================================================================
--  Tệp này CHỈ chèn dữ liệu. Cấu trúc bảng do migrations tạo ra:
--
--      npx sequelize-cli db:migrate      -- tạo/cập nhật bảng
--      mysql -u root -p jamesthew < db/query.sql   -- nạp dữ liệu mẫu
--
--  KHÁC BIỆT SO VỚI BẢN CŨ (và lý do):
--   1. Bỏ DROP DATABASE / CREATE DATABASE. Bản cũ xoá sạch cơ sở dữ liệu rồi
--      TRUNCATE các bảng vừa bị xoá -> toàn bộ tệp lỗi ngay từ dòng đầu. Seed
--      không được phép huỷ schema mà migrations vừa dựng.
--   2. Bỏ câu "ALTER TABLE contests ADD COLUMN banner_image". Cột này KHÔNG có
--      trong migration nào; model Contest từng khai báo nhầm nó và làm mọi truy
--      vấn Contest.findAll() đổ lỗi. Ảnh cuộc thi nay dùng cột thumbnail_url.
--   3. Bổ sung các cột mới: recipes.required_plan_id, contests.publish_status /
--      thumbnail_url, contest_submissions.title/content/image_url/status,
--      membership_plans.description.
--   4. Bổ sung các bảng chưa từng có dữ liệu mẫu (xem mục 0 bên dưới).
--   5. Sửa lỗi toàn vẹn của bản cũ: trùng slug cuộc thi, comments/likes trỏ tới
--      user không tồn tại, contests.author_id trỏ tới user không tồn tại,
--      difficulty sai hoa/thường, contests.status dùng giá trị 'active'/'ended'
--      không nằm trong danh sách hợp lệ của model (upcoming/ongoing/closed).
--
--  BỔ SUNG LẦN NÀY (theo kết quả rà soát độ phủ dữ liệu demo):
--   A. Người thắng giải được gán lại cho thành viên Premium/VIP. Bản cũ trao
--      giải cho hai tài khoản Free, trong khi quy tắc dự thi chỉ cho Premium/VIP
--      nộp bài -> dữ liệu mẫu tự mâu thuẫn với chính phần mềm.
--   B. Công thức VIP (72-Hour Sourdough) nay có đủ nguyên liệu, các bước, ảnh và
--      thẻ. Trước đây nó rỗng nên phần "khoá nội dung cho VIP" không giấu gì cả.
--   C. created_at / updated_at được trải đều theo thời gian thay vì cùng NOW(),
--      nhờ vậy các kiểu sắp xếp (mới nhất / cũ nhất / vừa cập nhật) và huy hiệu
--      "New" của Tips mới có ý nghĩa.
--   D. Thêm dữ liệu cho các trạng thái vòng đời chưa từng xuất hiện: tài khoản
--      pending / suspended, subscription cancelled, cuộc thi bị khoá, bình luận
--      bị khoá, FAQ ẩn / ngừng hiển thị, liên hệ đã đóng, và bản ghi đã xoá mềm
--      của recipe / tip / contest / bài dự thi.
--   E. Điền các trường Stripe cho subscription trả phí.
--   F. Mọi danh mục trong 13 danh mục dùng chung đều có ít nhất một nội dung, và
--      có bản ghi gắn nhiều danh mục để minh hoạ quan hệ nhiều-nhiều.
--   G. Đường dẫn ảnh được trỏ về đúng tệp có thật trong public/images. Bản cũ
--      trỏ tới nhiều tệp không tồn tại (wagyu-plated.jpg, kids-2026.jpg,
--      /images/tips/*, /images/avatars/*) nên thẻ nào cũng rơi vào ảnh dự phòng.
--
--  TÀI KHOẢN ĐĂNG NHẬP MẪU (mật khẩu đã băm bằng bcrypt, dùng được thật):
--      admin@jamesthew.com      / Admin@123456     (admin)
--      mọi tài khoản còn lại    / Password@123
-- =============================================================================

SET NAMES utf8mb4;

-- Sequelize mở kết nối với session time_zone = '+00:00' (UTC). Nếu tệp seed
-- chạy bằng múi giờ mặc định của máy chủ thì NOW() ghi xuống giờ địa phương, và
-- ứng dụng - vốn đọc bằng session UTC - sẽ thấy mọi bản ghi có created_at ở
-- TƯƠNG LAI (lệch đúng bằng offset múi giờ). Ép cùng múi giờ với ứng dụng.
SET time_zone = '+00:00';

SET FOREIGN_KEY_CHECKS = 0;

-- -----------------------------------------------------------------------------
-- 0. DỌN DỮ LIỆU CŨ
--    Xoá theo thứ tự NGƯỢC với thứ tự chèn (con trước, cha sau).
-- -----------------------------------------------------------------------------
DELETE FROM `contest_winners`;
DELETE FROM `contest_submissions`;
DELETE FROM `contest_categories`;
DELETE FROM `contests`;
DELETE FROM `tip_categories`;
DELETE FROM `tips`;
DELETE FROM `daily_limits`;
DELETE FROM `contacts`;
DELETE FROM `faqs`;
DELETE FROM `likes`;
DELETE FROM `comments`;
DELETE FROM `user_follows`;
DELETE FROM `saved_recipes`;
DELETE FROM `recipe_images`;
DELETE FROM `recipe_steps`;
DELETE FROM `recipe_ingredients`;
DELETE FROM `recipe_tags`;
DELETE FROM `recipe_categories`;
DELETE FROM `recipes`;
DELETE FROM `ingredients`;
DELETE FROM `tags`;
DELETE FROM `user_subscriptions`;
DELETE FROM `auth_tokens`;
DELETE FROM `user_sessions`;
DELETE FROM `user_roles`;
DELETE FROM `role_permissions`;
DELETE FROM `permissions`;
DELETE FROM `roles`;
DELETE FROM `user_profiles`;
DELETE FROM `users`;
DELETE FROM `membership_plans`;
-- KHÔNG xoá `categories`: bảng này là DỮ LIỆU THAM CHIẾU do migration
-- 20260731000005-seed-categories tạo ra (13 danh mục dùng chung cho Recipes,
-- Tips và Contests). Seed chỉ được TRỎ TỚI chúng, không được thay thế.

SET FOREIGN_KEY_CHECKS = 1;

-- =============================================================================
-- 1. PHÂN QUYỀN HỆ THỐNG (roles, permissions, role_permissions)
-- =============================================================================
INSERT INTO `roles` (`id`, `name`, `code`, `description`, `is_system_role`, `created_at`, `updated_at`) VALUES
('rol-admin', 'Administrator', 'admin', 'Toàn quyền quản trị hệ thống.', 1, NOW(), NOW()),
('rol-vip', 'VIP Member', 'vip', 'Thành viên gói cao nhất.', 1, NOW(), NOW()),
('rol-premium', 'Premium Member', 'premium', 'Thành viên gói trả phí.', 1, NOW(), NOW()),
('rol-free', 'Free Member', 'free', 'Thành viên miễn phí.', 1, NOW(), NOW());

INSERT INTO `permissions` (`id`, `name`, `code`, `description`, `module`, `created_at`, `updated_at`) VALUES
('per-recipe-read', 'View recipes', 'recipe.read', 'Xem công thức đã xuất bản.', 'recipes', NOW(), NOW()),
('per-recipe-write', 'Manage own recipes', 'recipe.write', 'Tạo / sửa / xoá công thức của chính mình.', 'recipes', NOW(), NOW()),
('per-recipe-admin', 'Manage all recipes', 'recipe.admin', 'Quản trị mọi công thức.', 'recipes', NOW(), NOW()),
('per-tip-read', 'View tips', 'tip.read', 'Xem mẹo nấu ăn.', 'tips', NOW(), NOW()),
('per-tip-write', 'Manage own tips', 'tip.write', 'Tạo / sửa / xoá mẹo của chính mình.', 'tips', NOW(), NOW()),
('per-contest-read', 'View contests', 'contest.read', 'Xem cuộc thi và bài dự thi.', 'contests', NOW(), NOW()),
('per-contest-write', 'Manage own contests', 'contest.write', 'Tạo / sửa / xoá cuộc thi của chính mình.', 'contests', NOW(), NOW()),
('per-entry-write', 'Submit contest entries', 'contest.entry.write', 'Nộp và quản lý bài dự thi của chính mình.', 'contests', NOW(), NOW()),
('per-entry-moderate', 'Moderate contest entries', 'contest.entry.moderate', 'Duyệt / từ chối bài dự thi.', 'contests', NOW(), NOW()),
('per-user-admin', 'Manage users', 'user.admin', 'Quản trị tài khoản người dùng.', 'users', NOW(), NOW());

-- Free: chỉ đọc. Premium/VIP: đọc + tự đăng bài. Admin: toàn quyền.
INSERT INTO `role_permissions` (`id`, `role_id`, `permission_id`, `assigned_at`, `created_at`, `updated_at`) VALUES
('rp-free-01', 'rol-free', 'per-recipe-read', NOW(), NOW(), NOW()),
('rp-free-02', 'rol-free', 'per-tip-read', NOW(), NOW(), NOW()),
('rp-free-03', 'rol-free', 'per-contest-read', NOW(), NOW(), NOW()),
('rp-prem-01', 'rol-premium', 'per-recipe-read', NOW(), NOW(), NOW()),
('rp-prem-02', 'rol-premium', 'per-recipe-write', NOW(), NOW(), NOW()),
('rp-prem-03', 'rol-premium', 'per-tip-read', NOW(), NOW(), NOW()),
('rp-prem-04', 'rol-premium', 'per-tip-write', NOW(), NOW(), NOW()),
('rp-prem-05', 'rol-premium', 'per-contest-read', NOW(), NOW(), NOW()),
('rp-prem-06', 'rol-premium', 'per-contest-write', NOW(), NOW(), NOW()),
('rp-prem-07', 'rol-premium', 'per-entry-write', NOW(), NOW(), NOW()),
('rp-vip-01', 'rol-vip', 'per-recipe-read', NOW(), NOW(), NOW()),
('rp-vip-02', 'rol-vip', 'per-recipe-write', NOW(), NOW(), NOW()),
('rp-vip-03', 'rol-vip', 'per-tip-read', NOW(), NOW(), NOW()),
('rp-vip-04', 'rol-vip', 'per-tip-write', NOW(), NOW(), NOW()),
('rp-vip-05', 'rol-vip', 'per-contest-read', NOW(), NOW(), NOW()),
('rp-vip-06', 'rol-vip', 'per-contest-write', NOW(), NOW(), NOW()),
('rp-vip-07', 'rol-vip', 'per-entry-write', NOW(), NOW(), NOW()),
('rp-adm-01', 'rol-admin', 'per-recipe-admin', NOW(), NOW(), NOW()),
('rp-adm-02', 'rol-admin', 'per-entry-moderate', NOW(), NOW(), NOW()),
('rp-adm-03', 'rol-admin', 'per-user-admin', NOW(), NOW(), NOW());

-- =============================================================================
-- 2. GÓI THÀNH VIÊN
--    id được ghi tường minh vì recipes.required_plan_id và
--    user_subscriptions.plan_id trỏ thẳng vào đây.
--    THỨ BẬC SUY RA TỪ price - không có tên gói nào bị ghi cứng trong mã nguồn.
-- =============================================================================
INSERT INTO `membership_plans` (`id`, `name`, `price`, `billing_cycle`, `features`, `is_popular`, `description`, `created_at`, `updated_at`) VALUES
(1, 'Free', 0.00, 'monthly',
 JSON_ARRAY('Basic access to recipes', 'Access to free recipes', 'Community forum (Read-only)', 'Basic weekly newsletter'),
 0, 'Browse every free recipe and all cooking tips.', NOW(), NOW()),
(2, 'Premium', 9.99, 'monthly',
 JSON_ARRAY('All Free features', 'Unlock Premium recipes', 'Step-by-step video tutorials', 'Private community access'),
 1, 'Unlock member-only recipes and publish your own.', NOW(), NOW()),
(3, 'VIP', 24.99, 'monthly',
 JSON_ARRAY('All Premium features', '1-on-1 Q&A with Chef James', 'Exclusive Masterclass courses', 'Downloadable resources'),
 0, 'Everything in Premium plus VIP-only masterclasses.', NOW(), NOW());

-- =============================================================================
-- 3. DANH MỤC — KHÔNG chèn ở đây (có chủ ý)
--
-- 13 danh mục dùng chung đã được migration 20260731000005-seed-categories tạo
-- sẵn: appetizers, soups, salads, main-courses, seafood, pasta-rice,
-- vegetarian, vegan, desserts, baking, breakfast, drinks, sauces-basics.
--
-- Bản seed cũ TRUNCATE bảng này rồi chèn 4 danh mục của riêng nó, tức là xoá
-- mất dữ liệu tham chiếu mà migration vừa dựng. Nay các bảng nối bên dưới TRA
-- CỨU THEO slug thay vì ghi cứng id, nên seed chạy đúng dù id do migration sinh
-- ra là gì.
--
-- CẢ 13 danh mục đều được gán nội dung ở mục 7 và mục 9 -> không còn nút lọc
-- nào bấm vào ra danh sách rỗng.
-- =============================================================================

-- =============================================================================
-- 4. TAGS & NGUYÊN LIỆU
-- =============================================================================
INSERT INTO `tags` (`id`, `name`, `slug`, `created_at`, `updated_at`) VALUES
('tag-11111111-1111-1111-1111-111111111111', 'Healthy', 'healthy', NOW(), NOW()),
('tag-22222222-2222-2222-2222-222222222222', 'Quick & Easy', 'quick-easy', NOW(), NOW()),
('tag-33333333-3333-3333-3333-333333333333', 'Gluten Free', 'gluten-free', NOW(), NOW()),
('tag-44444444-4444-4444-4444-444444444444', 'Comfort Food', 'comfort-food', NOW(), NOW());

INSERT INTO `ingredients` (`id`, `name`, `slug`, `description`, `created_at`, `updated_at`) VALUES
('ing-11111111-1111-1111-1111-111111111111', 'A5 Wagyu Beef', 'a5-wagyu-beef', 'Highest grade Japanese marbled beef.', NOW(), NOW()),
('ing-22222222-2222-2222-2222-222222222222', 'Truffle Butter', 'truffle-butter', 'Butter infused with black truffle.', NOW(), NOW()),
('ing-33333333-3333-3333-3333-333333333333', 'Spaghetti', 'spaghetti', 'Dried durum wheat pasta.', NOW(), NOW()),
('ing-44444444-4444-4444-4444-444444444444', 'Guanciale', 'guanciale', 'Cured pork cheek.', NOW(), NOW()),
('ing-55555555-5555-5555-5555-555555555555', 'Egg Yolk', 'egg-yolk', 'Fresh free-range egg yolks.', NOW(), NOW()),
('ing-66666666-6666-6666-6666-666666666666', 'Sourdough Bread', 'sourdough-bread', 'Naturally leavened loaf.', NOW(), NOW()),
('ing-77777777-7777-7777-7777-777777777777', 'Quinoa', 'quinoa', 'Protein-rich seed grain.', NOW(), NOW()),
('ing-88888888-8888-8888-8888-888888888888', 'Avocado', 'avocado', 'Ripe Hass avocado.', NOW(), NOW()),
-- Nguyên liệu bổ sung cho công thức VIP và bốn công thức mới ở mục 7.
('ing-99999999-9999-9999-9999-999999999999', 'Strong Bread Flour', 'strong-bread-flour', '12.5% protein flour for open-crumb loaves.', NOW(), NOW()),
('ing-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sourdough Starter', 'sourdough-starter', 'Mature 100% hydration levain.', NOW(), NOW()),
('ing-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Fine Sea Salt', 'fine-sea-salt', 'Unrefined fine sea salt.', NOW(), NOW()),
('ing-cccccccc-cccc-cccc-cccc-cccccccccccc', 'San Marzano Tomatoes', 'san-marzano-tomatoes', 'DOP peeled plum tomatoes.', NOW(), NOW()),
('ing-dddddddd-dddd-dddd-dddd-dddddddddddd', 'Sea Scallops', 'sea-scallops', 'Diver-caught scallops, roe removed.', NOW(), NOW()),
('ing-eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'Dark Chocolate 70%', 'dark-chocolate-70', 'Single-origin bittersweet chocolate.', NOW(), NOW()),
('ing-ffffffff-ffff-ffff-ffff-ffffffffffff', 'Robusta Coffee', 'robusta-coffee', 'Dark-roast Vietnamese robusta.', NOW(), NOW());

-- =============================================================================
-- 5. NGƯỜI DÙNG
--    Đủ mọi vai trò để thử ma trận quyền: admin / vip / premium / free.
--    Đủ mọi account_status để thử trang quản trị: active / pending / suspended.
--    Mật khẩu: admin -> Admin@123456, còn lại -> Password@123
--
--    stripe_customer_id có ràng buộc UNIQUE -> chỉ user đã từng thanh toán mới
--    có giá trị, các user còn lại để NULL (MySQL cho phép nhiều NULL).
--    created_at trải từ ~400 ngày trước tới vài ngày trước để danh sách thành
--    viên trong trang quản trị có thứ tự thời gian thật.
-- =============================================================================
INSERT INTO `users` (`id`, `email`, `username`, `password_hash`, `account_status`, `role`, `email_verified_at`, `last_login_at`, `stripe_customer_id`, `created_at`, `updated_at`) VALUES
('usr-11111111-1111-1111-1111-111111111111', 'admin@jamesthew.com', 'chef_james', '$2b$10$CeNQwTb5jH2ZJF73nVZmfOeMVSYGaYN7WcnUS6x.21LvbQebRtoxu', 'active', 'admin', DATE_SUB(NOW(), INTERVAL 400 DAY), NOW(), NULL, DATE_SUB(NOW(), INTERVAL 400 DAY), DATE_SUB(NOW(), INTERVAL 400 DAY)),
('usr-22222222-2222-2222-2222-222222222222', 'vu.lda.2510@aptechlearning.edu.vn', 'chef_user', '$2b$10$mml390a2Dnqu7GJXm5koHOVY2g/heQE1Xj4u2b3w79d9XG93ud2Ua', 'active', 'vip', DATE_SUB(NOW(), INTERVAL 300 DAY), NOW(), 'cus_SEEDvip22222222', DATE_SUB(NOW(), INTERVAL 300 DAY), DATE_SUB(NOW(), INTERVAL 10 DAY)),
('usr-33333333-3333-3333-3333-333333333333', 'sara.smith@example.com', 'sara_cook', '$2b$10$mml390a2Dnqu7GJXm5koHOVY2g/heQE1Xj4u2b3w79d9XG93ud2Ua', 'active', 'premium', DATE_SUB(NOW(), INTERVAL 200 DAY), DATE_SUB(NOW(), INTERVAL 2 DAY), 'cus_SEEDprem33333333', DATE_SUB(NOW(), INTERVAL 200 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY)),
('usr-44444444-4444-4444-4444-444444444444', 'john.doe@example.com', 'john_doe', '$2b$10$mml390a2Dnqu7GJXm5koHOVY2g/heQE1Xj4u2b3w79d9XG93ud2Ua', 'active', 'free', DATE_SUB(NOW(), INTERVAL 150 DAY), DATE_SUB(NOW(), INTERVAL 6 DAY), NULL, DATE_SUB(NOW(), INTERVAL 150 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY)),
('usr-55555555-5555-5555-5555-555555555555', 'marco.rossi@example.com', 'marco_rossi', '$2b$10$mml390a2Dnqu7GJXm5koHOVY2g/heQE1Xj4u2b3w79d9XG93ud2Ua', 'active', 'premium', DATE_SUB(NOW(), INTERVAL 100 DAY), DATE_SUB(NOW(), INTERVAL 1 DAY), 'cus_SEEDprem55555555', DATE_SUB(NOW(), INTERVAL 100 DAY), DATE_SUB(NOW(), INTERVAL 5 DAY)),
('usr-66666666-6666-6666-6666-666666666666', 'emma.lee@example.com', 'emma_lee', '$2b$10$mml390a2Dnqu7GJXm5koHOVY2g/heQE1Xj4u2b3w79d9XG93ud2Ua', 'active', 'free', NULL, DATE_SUB(NOW(), INTERVAL 12 DAY), 'cus_SEEDfree66666666', DATE_SUB(NOW(), INTERVAL 40 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY)),
-- Vừa đăng ký, CHƯA xác thực email -> account_status = 'pending'.
('usr-77777777-7777-7777-7777-777777777777', 'olivia.brown@example.com', 'olivia_brown', '$2b$10$mml390a2Dnqu7GJXm5koHOVY2g/heQE1Xj4u2b3w79d9XG93ud2Ua', 'pending', 'free', NULL, NULL, NULL, DATE_SUB(NOW(), INTERVAL 4 DAY), DATE_SUB(NOW(), INTERVAL 4 DAY)),
-- Bị tạm khoá vì spam bình luận -> account_status = 'suspended'.
('usr-88888888-8888-8888-8888-888888888888', 'liam.novak@example.com', 'liam_novak', '$2b$10$mml390a2Dnqu7GJXm5koHOVY2g/heQE1Xj4u2b3w79d9XG93ud2Ua', 'suspended', 'free', DATE_SUB(NOW(), INTERVAL 70 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY), NULL, DATE_SUB(NOW(), INTERVAL 70 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY));

-- avatar_url để NULL: kho ảnh trong public/ chưa có tệp avatar nào, trỏ tới
-- đường dẫn không tồn tại sẽ khiến mọi trang rơi vào ảnh dự phòng. Giao diện đã
-- có sẵn chữ cái đầu thay ảnh nên để NULL là trạng thái đúng.
INSERT INTO `user_profiles` (`id`, `user_id`, `first_name`, `last_name`, `display_name`, `avatar_url`, `biography`, `country`, `city`, `website`, `cooking_style`, `focus`, `location`, `phone`, `is_public`, `created_at`, `updated_at`) VALUES
('pro-11111111-1111-1111-1111-111111111111', 'usr-11111111-1111-1111-1111-111111111111', 'James', 'Thew', 'Chef James Thew', NULL, 'Executive Chef with 15+ years in Michelin-starred restaurants.', 'United Kingdom', 'London', 'https://jamesthew.com', 'Modern Gastronomy', 'Fine Dining, French & Fusion', 'London, UK', '+44 20 7946 0958', 1, DATE_SUB(NOW(), INTERVAL 400 DAY), DATE_SUB(NOW(), INTERVAL 400 DAY)),
('pro-22222222-2222-2222-2222-222222222222', 'usr-22222222-2222-2222-2222-222222222222', 'Vu', 'Le', 'Chef User', NULL, 'Home cook exploring Italian and BBQ techniques.', 'Vietnam', 'Hanoi', NULL, 'Modern Gastronomy', 'Italian, BBQ', 'Hanoi, Vietnam', NULL, 1, DATE_SUB(NOW(), INTERVAL 300 DAY), DATE_SUB(NOW(), INTERVAL 10 DAY)),
('pro-33333333-3333-3333-3333-333333333333', 'usr-33333333-3333-3333-3333-333333333333', 'Sara', 'Smith', 'Sara Smith', NULL, 'Plant-based recipe developer and food photographer.', 'United States', 'Portland', NULL, 'Plant Based', 'Vegan, Meal Prep', 'Portland, USA', NULL, 1, DATE_SUB(NOW(), INTERVAL 200 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY)),
('pro-44444444-4444-4444-4444-444444444444', 'usr-44444444-4444-4444-4444-444444444444', 'John', 'Doe', 'John Doe', NULL, 'Weeknight cook. Always looking for shortcuts that still taste good.', 'United States', 'Austin', NULL, NULL, NULL, 'Austin, USA', NULL, 1, DATE_SUB(NOW(), INTERVAL 150 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY)),
('pro-55555555-5555-5555-5555-555555555555', 'usr-55555555-5555-5555-5555-555555555555', 'Marco', 'Rossi', 'Marco Rossi', NULL, 'Third-generation pasta maker from Bologna.', 'Italy', 'Bologna', NULL, 'Traditional Italian', 'Pasta, Regional Italian', 'Bologna, Italy', NULL, 1, DATE_SUB(NOW(), INTERVAL 100 DAY), DATE_SUB(NOW(), INTERVAL 5 DAY)),
('pro-66666666-6666-6666-6666-666666666666', 'usr-66666666-6666-6666-6666-666666666666', 'Emma', 'Lee', 'Emma Lee', NULL, 'Baking beginner, sourdough obsessed.', 'Singapore', 'Singapore', NULL, NULL, NULL, 'Singapore', NULL, 1, DATE_SUB(NOW(), INTERVAL 40 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY)),
('pro-77777777-7777-7777-7777-777777777777', 'usr-77777777-7777-7777-7777-777777777777', 'Olivia', 'Brown', 'Olivia Brown', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1, DATE_SUB(NOW(), INTERVAL 4 DAY), DATE_SUB(NOW(), INTERVAL 4 DAY)),
('pro-88888888-8888-8888-8888-888888888888', 'usr-88888888-8888-8888-8888-888888888888', 'Liam', 'Novak', 'Liam Novak', NULL, 'Account under review.', 'Czechia', 'Brno', NULL, NULL, NULL, 'Brno, Czechia', NULL, 0, DATE_SUB(NOW(), INTERVAL 70 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY));

INSERT INTO `user_roles` (`id`, `user_id`, `role_id`, `assigned_at`, `created_at`, `updated_at`) VALUES
('urol-01', 'usr-11111111-1111-1111-1111-111111111111', 'rol-admin', DATE_SUB(NOW(), INTERVAL 400 DAY), DATE_SUB(NOW(), INTERVAL 400 DAY), DATE_SUB(NOW(), INTERVAL 400 DAY)),
('urol-02', 'usr-22222222-2222-2222-2222-222222222222', 'rol-vip', DATE_SUB(NOW(), INTERVAL 10 DAY), DATE_SUB(NOW(), INTERVAL 10 DAY), DATE_SUB(NOW(), INTERVAL 10 DAY)),
('urol-03', 'usr-33333333-3333-3333-3333-333333333333', 'rol-premium', DATE_SUB(NOW(), INTERVAL 20 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY)),
('urol-04', 'usr-44444444-4444-4444-4444-444444444444', 'rol-free', DATE_SUB(NOW(), INTERVAL 60 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY)),
('urol-05', 'usr-55555555-5555-5555-5555-555555555555', 'rol-premium', DATE_SUB(NOW(), INTERVAL 5 DAY), DATE_SUB(NOW(), INTERVAL 5 DAY), DATE_SUB(NOW(), INTERVAL 5 DAY)),
('urol-06', 'usr-66666666-6666-6666-6666-666666666666', 'rol-free', DATE_SUB(NOW(), INTERVAL 20 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY)),
('urol-07', 'usr-77777777-7777-7777-7777-777777777777', 'rol-free', DATE_SUB(NOW(), INTERVAL 4 DAY), DATE_SUB(NOW(), INTERVAL 4 DAY), DATE_SUB(NOW(), INTERVAL 4 DAY)),
('urol-08', 'usr-88888888-8888-8888-8888-888888888888', 'rol-free', DATE_SUB(NOW(), INTERVAL 70 DAY), DATE_SUB(NOW(), INTERVAL 70 DAY), DATE_SUB(NOW(), INTERVAL 70 DAY));

-- Phiên đăng nhập + refresh token mẫu (bảng auth_tokens phụ thuộc user_sessions).
INSERT INTO `user_sessions` (`id`, `user_id`, `session_token_id`, `refresh_token_hash`, `device_name`, `device_type`, `browser`, `operating_system`, `ip_address`, `country`, `city`, `last_activity_at`, `expires_at`, `created_at`, `updated_at`) VALUES
('ses-11111111-1111-1111-1111-111111111111', 'usr-11111111-1111-1111-1111-111111111111', 'sess-token-admin-0001', '$2b$10$yY60N7L2Evj9UMh8nD/ezue95TcwIzumP3YjsJONS8cxz9cl8xrUy', 'MacBook Pro', 'desktop', 'Chrome', 'macOS', '203.0.113.10', 'United Kingdom', 'London', NOW(), DATE_ADD(NOW(), INTERVAL 30 DAY), NOW(), NOW()),
('ses-22222222-2222-2222-2222-222222222222', 'usr-22222222-2222-2222-2222-222222222222', 'sess-token-vip-0002', '$2b$10$YFtcrqCJgmRkuLJSxMPrKOSWUyahedr25ZmG.GGdVACJ4EyOwnNW6', 'iPhone 15', 'mobile', 'Safari', 'iOS', '203.0.113.22', 'Vietnam', 'Hanoi', NOW(), DATE_ADD(NOW(), INTERVAL 30 DAY), NOW(), NOW());

-- token_hash có ràng buộc UNIQUE -> mỗi dòng phải là một chuỗi băm KHÁC nhau.
INSERT INTO `auth_tokens` (`id`, `session_id`, `token_type`, `token_hash`, `issued_at`, `expires_at`, `created_at`, `updated_at`) VALUES
('tok-11111111-1111-1111-1111-111111111111', 'ses-11111111-1111-1111-1111-111111111111', 'refresh', '$2b$10$ITPnjcO32PCR28btFOH40OjvtjPIWZ1bifJ1OgtNw4kisratUOHFG', NOW(), DATE_ADD(NOW(), INTERVAL 30 DAY), NOW(), NOW()),
('tok-22222222-2222-2222-2222-222222222222', 'ses-22222222-2222-2222-2222-222222222222', 'refresh', '$2b$10$RDj0yQnLouF6ZovNqoglEO0z370/bFQu2v79X1YxN8uOx1z7EgrXi', NOW(), DATE_ADD(NOW(), INTERVAL 30 DAY), NOW(), NOW());

-- =============================================================================
-- 6. SUBSCRIPTION
--    users.role chỉ là CACHE phân quyền; user_subscriptions mới là nguồn sự thật.
--    Vì vậy mỗi user trả phí ở trên đều phải có một subscription 'active' tương ứng,
--    nếu không membershipService sẽ hạ họ về gói Free.
--
--    stripe_session_id có ràng buộc UNIQUE (uq_subscriptions_stripe_session_id):
--    mỗi lần thanh toán chỉ sinh đúng một subscription, kể cả khi webhook và
--    trang /checkout-success chạy đồng thời. Các dòng không đi qua Stripe để NULL.
--
--    LƯU Ý VỀ ID: tiền tố 'sub-' được dùng cho CẢ user_subscriptions và
--    contest_submissions. Hai bảng khác nhau nên khoá chính không đụng nhau.
-- =============================================================================
INSERT INTO `user_subscriptions` (`id`, `user_id`, `plan_id`, `status`, `start_date`, `end_date`, `auto_renew`, `amount_paid`, `currency`, `billing_periods`, `stripe_session_id`, `stripe_payment_intent_id`, `cancelled_at`, `created_at`, `updated_at`) VALUES
('sub-22222222-2222-2222-2222-222222222222', 'usr-22222222-2222-2222-2222-222222222222', 3, 'active', DATE_SUB(NOW(), INTERVAL 10 DAY), DATE_ADD(NOW(), INTERVAL 355 DAY), 1, 299.88, 'usd', 12, 'cs_test_seed_vip_22222222', 'pi_test_seed_vip_22222222', NULL, DATE_SUB(NOW(), INTERVAL 10 DAY), DATE_SUB(NOW(), INTERVAL 10 DAY)),
('sub-33333333-3333-3333-3333-333333333333', 'usr-33333333-3333-3333-3333-333333333333', 2, 'active', DATE_SUB(NOW(), INTERVAL 20 DAY), DATE_ADD(NOW(), INTERVAL 10 DAY), 1, 9.99, 'usd', 1, 'cs_test_seed_prem_33333333', 'pi_test_seed_prem_33333333', NULL, DATE_SUB(NOW(), INTERVAL 20 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY)),
('sub-55555555-5555-5555-5555-555555555555', 'usr-55555555-5555-5555-5555-555555555555', 2, 'active', DATE_SUB(NOW(), INTERVAL 5 DAY), DATE_ADD(NOW(), INTERVAL 25 DAY), 0, 9.99, 'usd', 1, 'cs_test_seed_prem_55555555', 'pi_test_seed_prem_55555555', NULL, DATE_SUB(NOW(), INTERVAL 5 DAY), DATE_SUB(NOW(), INTERVAL 5 DAY)),
-- Gói đã hết hạn: dùng để kiểm tra việc tự động hạ cấp về Free.
('sub-44444444-4444-4444-4444-444444444444', 'usr-44444444-4444-4444-4444-444444444444', 2, 'expired', DATE_SUB(NOW(), INTERVAL 90 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY), 0, 9.99, 'usd', 1, 'cs_test_seed_expired_44444444', 'pi_test_seed_expired_44444444', NULL, DATE_SUB(NOW(), INTERVAL 90 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY)),
-- Người dùng TỰ HUỶ giữa chừng: status = 'cancelled' và cancelled_at có giá trị.
-- end_date đã qua nên membershipService trả về gói Free, khớp với users.role.
('sub-66666666-6666-6666-6666-666666666666', 'usr-66666666-6666-6666-6666-666666666666', 2, 'cancelled', DATE_SUB(NOW(), INTERVAL 50 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY), 0, 9.99, 'usd', 1, 'cs_test_seed_cancel_66666666', 'pi_test_seed_cancel_66666666', DATE_SUB(NOW(), INTERVAL 25 DAY), DATE_SUB(NOW(), INTERVAL 50 DAY), DATE_SUB(NOW(), INTERVAL 25 DAY));

-- =============================================================================
-- 7. CÔNG THỨC
--    required_plan_id là NGUỒN SỰ THẬT cho quyền xem; is_premium chỉ là cache
--    (NULL <-> 0, khác NULL <-> 1). Hai cột này KHÔNG được lệch nhau.
--
--    THỜI GIAN: created_at trải từ 200 ngày trước tới 3 ngày trước, và một số
--    bài có updated_at mới hơn hẳn created_at -> ba kiểu sắp xếp (Newest /
--    Oldest / Recently Updated) cho ra ba thứ tự KHÁC nhau.
--
--    ẢNH: chỉ dùng bốn tệp có thật trong public/images/recipes. Dùng lại ảnh cho
--    nhiều công thức là chấp nhận được với dữ liệu demo; trỏ tới tệp không tồn
--    tại thì thẻ nào cũng rơi vào ảnh dự phòng. Bản nháp rec-6 để NULL để minh
--    hoạ đúng trạng thái "chưa có ảnh".
-- =============================================================================
INSERT INTO `recipes` (`id`, `user_id`, `title`, `slug`, `description`, `prep_time_minutes`, `cook_time_minutes`, `servings`, `difficulty`, `status`, `thumbnail_url`, `is_featured`, `is_premium`, `required_plan_id`, `created_at`, `updated_at`, `deleted_at`) VALUES
('rec-11111111-1111-1111-1111-111111111111', 'usr-11111111-1111-1111-1111-111111111111', 'Truffle Infused Wagyu Steak', 'truffle-infused-wagyu-steak', 'Pan-seared A5 Wagyu beef served with truffle butter and a red wine reduction.', 15, 20, 2, 'Hard', 'published', '/images/recipes/wagyu.jpg', 1, 1, 2, DATE_SUB(NOW(), INTERVAL 150 DAY), DATE_SUB(NOW(), INTERVAL 12 DAY), NULL),
('rec-22222222-2222-2222-2222-222222222222', 'usr-11111111-1111-1111-1111-111111111111', 'Classic Italian Carbonara', 'classic-italian-carbonara', 'Traditional Roman pasta with guanciale, pecorino and fresh egg yolks.', 10, 15, 4, 'Medium', 'published', '/images/recipes/carbonara.jpg', 0, 0, NULL, DATE_SUB(NOW(), INTERVAL 120 DAY), DATE_SUB(NOW(), INTERVAL 120 DAY), NULL),
('rec-33333333-3333-3333-3333-333333333333', 'usr-22222222-2222-2222-2222-222222222222', 'Crispy Garlic Bruschetta', 'crispy-garlic-bruschetta', 'Toasted sourdough topped with fresh tomatoes, basil and garlic oil.', 10, 5, 6, 'Easy', 'published', '/images/recipes/bruschetta.jpg', 1, 0, NULL, DATE_SUB(NOW(), INTERVAL 90 DAY), DATE_SUB(NOW(), INTERVAL 45 DAY), NULL),
('rec-44444444-4444-4444-4444-444444444444', 'usr-33333333-3333-3333-3333-333333333333', 'Roasted Avocado Quinoa Bowl', 'roasted-avocado-quinoa-bowl', 'Healthy power bowl with roasted avocado, quinoa and tahini dressing.', 15, 20, 2, 'Easy', 'published', '/images/recipes/quinoa.jpg', 0, 0, NULL, DATE_SUB(NOW(), INTERVAL 60 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY), NULL),
-- Bài chỉ dành cho VIP (gói đắt nhất) - dùng để thử phân tầng quyền xem.
-- Nội dung ĐẦY ĐỦ (nguyên liệu / các bước / ảnh / thẻ) thì phần khoá nội dung
-- mới có gì để giấu người xem chưa đủ gói.
('rec-55555555-5555-5555-5555-555555555555', 'usr-11111111-1111-1111-1111-111111111111', 'Masterclass: 72-Hour Sourdough', 'masterclass-72-hour-sourdough', 'The full VIP masterclass method for a naturally leavened, open-crumb loaf.', 60, 45, 2, 'Hard', 'published', '/images/recipes/bruschetta.jpg', 1, 1, 3, DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 2 DAY), NULL),
-- Bản nháp: chỉ tác giả và admin nhìn thấy. Không có ảnh -> minh hoạ placeholder.
('rec-66666666-6666-6666-6666-666666666666', 'usr-55555555-5555-5555-5555-555555555555', 'Work in Progress: Tagliatelle al Ragu', 'wip-tagliatelle-al-ragu', 'Still testing the ratio of milk to wine in the soffritto.', 30, 180, 6, 'Medium', 'draft', NULL, 0, 0, NULL, DATE_SUB(NOW(), INTERVAL 10 DAY), DATE_SUB(NOW(), INTERVAL 10 DAY), NULL),
-- ĐÃ XOÁ MỀM: vẫn nằm trong bảng nhưng mọi truy vấn qua Sequelize (paranoid)
-- đều bỏ qua. Dùng để kiểm chứng rằng bài đã xoá không rò rỉ ra trang công khai.
('rec-77777777-7777-7777-7777-777777777777', 'usr-11111111-1111-1111-1111-111111111111', 'Retired: Foie Gras Terrine', 'retired-foie-gras-terrine', 'Removed from the site while the sourcing policy is being rewritten.', 45, 90, 8, 'Hard', 'published', NULL, 0, 1, 2, DATE_SUB(NOW(), INTERVAL 200 DAY), DATE_SUB(NOW(), INTERVAL 180 DAY), DATE_SUB(NOW(), INTERVAL 175 DAY)),
-- Bốn công thức bổ sung để mọi danh mục dùng chung đều có nội dung.
('rec-88888888-8888-8888-8888-888888888888', 'usr-33333333-3333-3333-3333-333333333333', 'Roasted Tomato & Basil Soup', 'roasted-tomato-basil-soup', 'Slow-roasted San Marzano tomatoes blended with basil and a splash of cream.', 15, 50, 4, 'Easy', 'published', '/images/recipes/quinoa.jpg', 0, 0, NULL, DATE_SUB(NOW(), INTERVAL 25 DAY), DATE_SUB(NOW(), INTERVAL 25 DAY), NULL),
('rec-99999999-9999-9999-9999-999999999999', 'usr-11111111-1111-1111-1111-111111111111', 'Lemon Butter Seared Scallops', 'lemon-butter-seared-scallops', 'Diver scallops seared hard for ninety seconds and finished in truffle butter.', 10, 5, 2, 'Medium', 'published', '/images/recipes/wagyu.jpg', 0, 1, 2, DATE_SUB(NOW(), INTERVAL 18 DAY), DATE_SUB(NOW(), INTERVAL 18 DAY), NULL),
('rec-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'usr-22222222-2222-2222-2222-222222222222', 'Iced Vietnamese Egg Coffee', 'iced-vietnamese-egg-coffee', 'Whipped egg yolk and condensed milk poured over strong iced robusta.', 10, 5, 1, 'Easy', 'published', '/images/recipes/carbonara.jpg', 0, 0, NULL, DATE_SUB(NOW(), INTERVAL 7 DAY), DATE_SUB(NOW(), INTERVAL 7 DAY), NULL),
('rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'usr-55555555-5555-5555-5555-555555555555', 'Salted Caramel Chocolate Pots', 'salted-caramel-chocolate-pots', 'Baked 70% chocolate pots with a salted caramel layer hidden underneath.', 20, 25, 6, 'Medium', 'published', '/images/recipes/bruschetta.jpg', 1, 0, NULL, DATE_SUB(NOW(), INTERVAL 3 DAY), DATE_SUB(NOW(), INTERVAL 1 DAY), NULL);

-- category_id lấy bằng SELECT theo slug: id do migration sinh ra nên không thể
-- ghi cứng trong tệp seed.
--
-- rec-4 gắn BA danh mục (vegan / salads / vegetarian) để minh hoạ quan hệ
-- nhiều-nhiều; các công thức khác cũng có bài gắn hai danh mục.
-- Danh sách này phủ ĐỦ 13 danh mục dùng chung.
INSERT INTO `recipe_categories` (`recipe_id`, `category_id`, `created_at`, `updated_at`)
SELECT r.rid, c.id, NOW(), NOW() FROM (
  SELECT 'rec-11111111-1111-1111-1111-111111111111' rid, 'main-courses' slug UNION ALL
  SELECT 'rec-22222222-2222-2222-2222-222222222222', 'pasta-rice'    UNION ALL
  SELECT 'rec-33333333-3333-3333-3333-333333333333', 'appetizers'    UNION ALL
  SELECT 'rec-44444444-4444-4444-4444-444444444444', 'vegan'         UNION ALL
  SELECT 'rec-44444444-4444-4444-4444-444444444444', 'salads'        UNION ALL
  SELECT 'rec-44444444-4444-4444-4444-444444444444', 'vegetarian'    UNION ALL
  SELECT 'rec-55555555-5555-5555-5555-555555555555', 'baking'        UNION ALL
  SELECT 'rec-55555555-5555-5555-5555-555555555555', 'breakfast'     UNION ALL
  SELECT 'rec-66666666-6666-6666-6666-666666666666', 'pasta-rice'    UNION ALL
  SELECT 'rec-77777777-7777-7777-7777-777777777777', 'appetizers'    UNION ALL
  SELECT 'rec-88888888-8888-8888-8888-888888888888', 'soups'         UNION ALL
  SELECT 'rec-88888888-8888-8888-8888-888888888888', 'vegetarian'    UNION ALL
  SELECT 'rec-99999999-9999-9999-9999-999999999999', 'seafood'       UNION ALL
  SELECT 'rec-99999999-9999-9999-9999-999999999999', 'main-courses'  UNION ALL
  SELECT 'rec-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'drinks'       UNION ALL
  SELECT 'rec-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'breakfast'    UNION ALL
  SELECT 'rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'desserts'     UNION ALL
  SELECT 'rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'baking'
) r JOIN `categories` c ON c.slug = r.slug;

INSERT INTO `recipe_tags` (`recipe_id`, `tag_id`, `created_at`, `updated_at`) VALUES
('rec-11111111-1111-1111-1111-111111111111', 'tag-44444444-4444-4444-4444-444444444444', NOW(), NOW()),
('rec-22222222-2222-2222-2222-222222222222', 'tag-44444444-4444-4444-4444-444444444444', NOW(), NOW()),
('rec-33333333-3333-3333-3333-333333333333', 'tag-22222222-2222-2222-2222-222222222222', NOW(), NOW()),
('rec-44444444-4444-4444-4444-444444444444', 'tag-11111111-1111-1111-1111-111111111111', NOW(), NOW()),
('rec-44444444-4444-4444-4444-444444444444', 'tag-33333333-3333-3333-3333-333333333333', NOW(), NOW()),
('rec-55555555-5555-5555-5555-555555555555', 'tag-44444444-4444-4444-4444-444444444444', NOW(), NOW()),
('rec-88888888-8888-8888-8888-888888888888', 'tag-11111111-1111-1111-1111-111111111111', NOW(), NOW()),
('rec-99999999-9999-9999-9999-999999999999', 'tag-33333333-3333-3333-3333-333333333333', NOW(), NOW()),
('rec-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'tag-22222222-2222-2222-2222-222222222222', NOW(), NOW()),
('rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'tag-44444444-4444-4444-4444-444444444444', NOW(), NOW());

INSERT INTO `recipe_ingredients` (`recipe_id`, `ingredient_id`, `quantity`, `unit`, `note`, `created_at`, `updated_at`) VALUES
('rec-11111111-1111-1111-1111-111111111111', 'ing-11111111-1111-1111-1111-111111111111', 250.00, 'grams', 'Room temperature', NOW(), NOW()),
('rec-11111111-1111-1111-1111-111111111111', 'ing-22222222-2222-2222-2222-222222222222', 2.00, 'tbsp', 'For basting', NOW(), NOW()),
('rec-22222222-2222-2222-2222-222222222222', 'ing-33333333-3333-3333-3333-333333333333', 400.00, 'grams', NULL, NOW(), NOW()),
('rec-22222222-2222-2222-2222-222222222222', 'ing-44444444-4444-4444-4444-444444444444', 150.00, 'grams', 'Diced', NOW(), NOW()),
('rec-22222222-2222-2222-2222-222222222222', 'ing-55555555-5555-5555-5555-555555555555', 4.00, 'pieces', 'Yolks only', NOW(), NOW()),
('rec-33333333-3333-3333-3333-333333333333', 'ing-66666666-6666-6666-6666-666666666666', 6.00, 'slices', 'Thick cut', NOW(), NOW()),
('rec-44444444-4444-4444-4444-444444444444', 'ing-77777777-7777-7777-7777-777777777777', 200.00, 'grams', 'Rinsed', NOW(), NOW()),
('rec-44444444-4444-4444-4444-444444444444', 'ing-88888888-8888-8888-8888-888888888888', 2.00, 'pieces', 'Halved and roasted', NOW(), NOW()),
-- Công thức VIP: nội dung đầy đủ để phần khoá theo gói có gì để giấu.
('rec-55555555-5555-5555-5555-555555555555', 'ing-99999999-9999-9999-9999-999999999999', 1000.00, 'grams', 'Autolyse for 45 minutes first', NOW(), NOW()),
('rec-55555555-5555-5555-5555-555555555555', 'ing-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 200.00, 'grams', 'Fed 6 hours before mixing', NOW(), NOW()),
('rec-55555555-5555-5555-5555-555555555555', 'ing-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 20.00, 'grams', 'Added after autolyse', NOW(), NOW()),
-- Bốn công thức bổ sung.
('rec-88888888-8888-8888-8888-888888888888', 'ing-cccccccc-cccc-cccc-cccc-cccccccccccc', 800.00, 'grams', 'Drained, roasted at 200C', NOW(), NOW()),
('rec-88888888-8888-8888-8888-888888888888', 'ing-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 5.00, 'grams', 'To taste', NOW(), NOW()),
('rec-99999999-9999-9999-9999-999999999999', 'ing-dddddddd-dddd-dddd-dddd-dddddddddddd', 12.00, 'pieces', 'Patted completely dry', NOW(), NOW()),
('rec-99999999-9999-9999-9999-999999999999', 'ing-22222222-2222-2222-2222-222222222222', 2.00, 'tbsp', 'Added off the heat', NOW(), NOW()),
('rec-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ing-ffffffff-ffff-ffff-ffff-ffffffffffff', 20.00, 'grams', 'Ground fine for a phin filter', NOW(), NOW()),
('rec-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ing-55555555-5555-5555-5555-555555555555', 2.00, 'pieces', 'Whipped with condensed milk', NOW(), NOW()),
('rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'ing-eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 200.00, 'grams', 'Chopped, melted over a bain-marie', NOW(), NOW()),
('rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'ing-55555555-5555-5555-5555-555555555555', 3.00, 'pieces', 'Room temperature', NOW(), NOW());

INSERT INTO `recipe_steps` (`id`, `recipe_id`, `step_number`, `title`, `instruction`, `image_url`, `created_at`, `updated_at`) VALUES
('stp-11111111-1111-1111-1111-111111111111', 'rec-11111111-1111-1111-1111-111111111111', 1, 'Preparation', 'Season the Wagyu beef generously with sea salt and cracked black pepper. Rest at room temperature for 30 minutes.', NULL, NOW(), NOW()),
('stp-22222222-2222-2222-2222-222222222222', 'rec-11111111-1111-1111-1111-111111111111', 2, 'Searing', 'Heat a cast-iron skillet over high heat. Sear the steak for 2 minutes on each side.', '/images/recipes/wagyu.jpg', NOW(), NOW()),
('stp-33333333-3333-3333-3333-333333333333', 'rec-11111111-1111-1111-1111-111111111111', 3, 'Basting', 'Lower the heat, add truffle butter and baste continuously for 1 minute. Rest for 8 minutes before slicing.', NULL, NOW(), NOW()),
('stp-44444444-4444-4444-4444-444444444444', 'rec-22222222-2222-2222-2222-222222222222', 1, 'Render the guanciale', 'Cook the diced guanciale in a cold pan over medium heat until the fat renders and the edges crisp.', NULL, NOW(), NOW()),
('stp-55555555-5555-5555-5555-555555555555', 'rec-22222222-2222-2222-2222-222222222222', 2, 'Emulsify', 'Whisk yolks with pecorino. Off the heat, toss the drained pasta with the guanciale, then the yolk mixture, loosening with pasta water.', '/images/recipes/carbonara.jpg', NOW(), NOW()),
('stp-66666666-6666-6666-6666-666666666666', 'rec-33333333-3333-3333-3333-333333333333', 1, 'Toast', 'Grill the sourdough slices until charred at the edges, then rub with a raw garlic clove.', NULL, NOW(), NOW()),
('stp-77777777-7777-7777-7777-777777777777', 'rec-44444444-4444-4444-4444-444444444444', 1, 'Cook the quinoa', 'Simmer the quinoa in salted water for 15 minutes, then drain and fluff.', NULL, NOW(), NOW()),
-- Công thức VIP: năm bước đầy đủ.
('stp-88888888-8888-8888-8888-888888888888', 'rec-55555555-5555-5555-5555-555555555555', 1, 'Autolyse', 'Mix the flour with 750g water until no dry patches remain. Cover and rest for 45 minutes before adding starter or salt.', NULL, DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY)),
('stp-99999999-9999-9999-9999-999999999999', 'rec-55555555-5555-5555-5555-555555555555', 2, 'Mix and salt', 'Pinch in the starter, wait 20 minutes, then add the salt with the final 30g of water. Work it through until the dough tightens.', NULL, DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY)),
('stp-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'rec-55555555-5555-5555-5555-555555555555', 3, 'Bulk fermentation', 'Four sets of coil folds at 30 minute intervals, then rest until the dough has risen by 50% and is domed at the edges.', '/images/recipes/bruschetta.jpg', DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY)),
('stp-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'rec-55555555-5555-5555-5555-555555555555', 4, 'Shape and retard', 'Pre-shape, bench rest 30 minutes, shape tight and retard in the fridge at 4C for 48 to 72 hours.', NULL, DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY)),
('stp-cccccccc-cccc-cccc-cccc-cccccccccccc', 'rec-55555555-5555-5555-5555-555555555555', 5, 'Bake', 'Bake from cold in a preheated Dutch oven: 20 minutes lidded at 250C, then 25 minutes uncovered at 230C. Cool for 2 hours before slicing.', '/images/recipes/bruschetta.jpg', DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY)),
-- Bốn công thức bổ sung: hai bước mỗi bài.
('stp-dddddddd-dddd-dddd-dddd-dddddddddddd', 'rec-88888888-8888-8888-8888-888888888888', 1, 'Roast the tomatoes', 'Toss the drained tomatoes with olive oil and roast at 200C for 40 minutes until the edges catch.', NULL, DATE_SUB(NOW(), INTERVAL 25 DAY), DATE_SUB(NOW(), INTERVAL 25 DAY)),
('stp-eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'rec-88888888-8888-8888-8888-888888888888', 2, 'Blend and finish', 'Blend with hot stock and a handful of basil, then season and loosen with cream to taste.', NULL, DATE_SUB(NOW(), INTERVAL 25 DAY), DATE_SUB(NOW(), INTERVAL 25 DAY)),
('stp-ffffffff-ffff-ffff-ffff-ffffffffffff', 'rec-99999999-9999-9999-9999-999999999999', 1, 'Dry and sear', 'Pat the scallops bone dry. Sear in a smoking pan for 90 seconds without moving them.', NULL, DATE_SUB(NOW(), INTERVAL 18 DAY), DATE_SUB(NOW(), INTERVAL 18 DAY)),
('stp-a1111111-1111-1111-1111-111111111111', 'rec-99999999-9999-9999-9999-999999999999', 2, 'Finish in butter', 'Flip, kill the heat, add truffle butter and lemon, and spoon it over for 30 seconds.', NULL, DATE_SUB(NOW(), INTERVAL 18 DAY), DATE_SUB(NOW(), INTERVAL 18 DAY)),
('stp-a2222222-2222-2222-2222-222222222222', 'rec-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, 'Brew', 'Brew 20g of coffee through a phin filter directly over ice.', NULL, DATE_SUB(NOW(), INTERVAL 7 DAY), DATE_SUB(NOW(), INTERVAL 7 DAY)),
('stp-a3333333-3333-3333-3333-333333333333', 'rec-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 2, 'Whip and pour', 'Whip the yolks with condensed milk until pale and thick, then float the mixture on top.', NULL, DATE_SUB(NOW(), INTERVAL 7 DAY), DATE_SUB(NOW(), INTERVAL 7 DAY)),
('stp-a4444444-4444-4444-4444-444444444444', 'rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 1, 'Caramel base', 'Cook sugar to a dark amber, stop it with cream, salt heavily and divide between six ramekins.', NULL, DATE_SUB(NOW(), INTERVAL 3 DAY), DATE_SUB(NOW(), INTERVAL 3 DAY)),
('stp-a5555555-5555-5555-5555-555555555555', 'rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 2, 'Chocolate layer', 'Fold melted chocolate into the yolks, pour over the set caramel and bake in a water bath for 25 minutes.', NULL, DATE_SUB(NOW(), INTERVAL 3 DAY), DATE_SUB(NOW(), INTERVAL 3 DAY));

INSERT INTO `recipe_images` (`id`, `recipe_id`, `image_url`, `alt_text`, `display_order`, `created_at`, `updated_at`) VALUES
('img-11111111-1111-1111-1111-111111111111', 'rec-11111111-1111-1111-1111-111111111111', '/images/recipes/wagyu.jpg', 'Sliced Wagyu steak with truffle butter', 1, NOW(), NOW()),
('img-22222222-2222-2222-2222-222222222222', 'rec-11111111-1111-1111-1111-111111111111', '/images/recipes/carbonara.jpg', 'The finished plate alongside the pasta course', 2, NOW(), NOW()),
('img-33333333-3333-3333-3333-333333333333', 'rec-22222222-2222-2222-2222-222222222222', '/images/recipes/carbonara.jpg', 'Bowl of carbonara with cracked pepper', 1, NOW(), NOW()),
('img-44444444-4444-4444-4444-444444444444', 'rec-33333333-3333-3333-3333-333333333333', '/images/recipes/bruschetta.jpg', 'Bruschetta on a wooden board', 1, NOW(), NOW()),
('img-55555555-5555-5555-5555-555555555555', 'rec-44444444-4444-4444-4444-444444444444', '/images/recipes/quinoa.jpg', 'Quinoa bowl with roasted avocado', 1, NOW(), NOW()),
-- Công thức VIP: hai ảnh trong thư viện.
('img-66666666-6666-6666-6666-666666666666', 'rec-55555555-5555-5555-5555-555555555555', '/images/recipes/bruschetta.jpg', 'The finished loaf, crust scored and blistered', 1, DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY)),
('img-77777777-7777-7777-7777-777777777777', 'rec-55555555-5555-5555-5555-555555555555', '/images/recipes/quinoa.jpg', 'Open crumb shot after a two hour cool', 2, DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY)),
('img-88888888-8888-8888-8888-888888888888', 'rec-88888888-8888-8888-8888-888888888888', '/images/recipes/quinoa.jpg', 'Roasted tomato soup with torn basil', 1, DATE_SUB(NOW(), INTERVAL 25 DAY), DATE_SUB(NOW(), INTERVAL 25 DAY)),
('img-99999999-9999-9999-9999-999999999999', 'rec-99999999-9999-9999-9999-999999999999', '/images/recipes/wagyu.jpg', 'Scallops with a deep golden crust', 1, DATE_SUB(NOW(), INTERVAL 18 DAY), DATE_SUB(NOW(), INTERVAL 18 DAY)),
('img-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'rec-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '/images/recipes/carbonara.jpg', 'Iced egg coffee in a tall glass', 1, DATE_SUB(NOW(), INTERVAL 7 DAY), DATE_SUB(NOW(), INTERVAL 7 DAY)),
('img-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '/images/recipes/bruschetta.jpg', 'Chocolate pots with flaked salt on top', 1, DATE_SUB(NOW(), INTERVAL 3 DAY), DATE_SUB(NOW(), INTERVAL 3 DAY));

-- =============================================================================
-- 8. TƯƠNG TÁC (lưu công thức, theo dõi, like, bình luận)
-- =============================================================================
INSERT INTO `saved_recipes` (`id`, `user_id`, `recipe_id`, `created_at`, `updated_at`) VALUES
('sav-11111111-1111-1111-1111-111111111111', 'usr-44444444-4444-4444-4444-444444444444', 'rec-22222222-2222-2222-2222-222222222222', DATE_SUB(NOW(), INTERVAL 80 DAY), DATE_SUB(NOW(), INTERVAL 80 DAY)),
('sav-22222222-2222-2222-2222-222222222222', 'usr-44444444-4444-4444-4444-444444444444', 'rec-33333333-3333-3333-3333-333333333333', DATE_SUB(NOW(), INTERVAL 40 DAY), DATE_SUB(NOW(), INTERVAL 40 DAY)),
('sav-33333333-3333-3333-3333-333333333333', 'usr-33333333-3333-3333-3333-333333333333', 'rec-11111111-1111-1111-1111-111111111111', DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY)),
('sav-44444444-4444-4444-4444-444444444444', 'usr-66666666-6666-6666-6666-666666666666', 'rec-44444444-4444-4444-4444-444444444444', DATE_SUB(NOW(), INTERVAL 15 DAY), DATE_SUB(NOW(), INTERVAL 15 DAY)),
('sav-55555555-5555-5555-5555-555555555555', 'usr-66666666-6666-6666-6666-666666666666', 'rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', DATE_SUB(NOW(), INTERVAL 2 DAY), DATE_SUB(NOW(), INTERVAL 2 DAY));

INSERT INTO `user_follows` (`id`, `follower_id`, `following_id`, `created_at`, `updated_at`) VALUES
('fol-11111111-1111-1111-1111-111111111111', 'usr-44444444-4444-4444-4444-444444444444', 'usr-11111111-1111-1111-1111-111111111111', DATE_SUB(NOW(), INTERVAL 100 DAY), DATE_SUB(NOW(), INTERVAL 100 DAY)),
('fol-22222222-2222-2222-2222-222222222222', 'usr-33333333-3333-3333-3333-333333333333', 'usr-11111111-1111-1111-1111-111111111111', DATE_SUB(NOW(), INTERVAL 90 DAY), DATE_SUB(NOW(), INTERVAL 90 DAY)),
('fol-33333333-3333-3333-3333-333333333333', 'usr-66666666-6666-6666-6666-666666666666', 'usr-33333333-3333-3333-3333-333333333333', DATE_SUB(NOW(), INTERVAL 25 DAY), DATE_SUB(NOW(), INTERVAL 25 DAY)),
('fol-44444444-4444-4444-4444-444444444444', 'usr-22222222-2222-2222-2222-222222222222', 'usr-55555555-5555-5555-5555-555555555555', DATE_SUB(NOW(), INTERVAL 20 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY));

-- likes / comments là quan hệ polymorphic: target_id trỏ tới recipe, tip hoặc
-- contest tuỳ target_type, nên KHÔNG có khoá ngoại trên target_id.
-- Lượt thích trải trên nhiều công thức để sắp xếp "Popular" cho ra thứ tự thật.
INSERT INTO `likes` (`id`, `user_id`, `target_id`, `target_type`, `created_at`, `updated_at`) VALUES
('lik-11111111-1111-1111-1111-111111111111', 'usr-44444444-4444-4444-4444-444444444444', 'rec-22222222-2222-2222-2222-222222222222', 'recipe', DATE_SUB(NOW(), INTERVAL 80 DAY), DATE_SUB(NOW(), INTERVAL 80 DAY)),
('lik-22222222-2222-2222-2222-222222222222', 'usr-33333333-3333-3333-3333-333333333333', 'rec-22222222-2222-2222-2222-222222222222', 'recipe', DATE_SUB(NOW(), INTERVAL 70 DAY), DATE_SUB(NOW(), INTERVAL 70 DAY)),
('lik-33333333-3333-3333-3333-333333333333', 'usr-66666666-6666-6666-6666-666666666666', 'rec-33333333-3333-3333-3333-333333333333', 'recipe', DATE_SUB(NOW(), INTERVAL 35 DAY), DATE_SUB(NOW(), INTERVAL 35 DAY)),
('lik-44444444-4444-4444-4444-444444444444', 'usr-22222222-2222-2222-2222-222222222222', 'cts-11111111-1111-1111-1111-111111111111', 'contest', DATE_SUB(NOW(), INTERVAL 20 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY)),
('lik-55555555-5555-5555-5555-555555555555', 'usr-33333333-3333-3333-3333-333333333333', 'tip-11111111-1111-1111-1111-111111111111', 'tip', DATE_SUB(NOW(), INTERVAL 40 DAY), DATE_SUB(NOW(), INTERVAL 40 DAY)),
('lik-66666666-6666-6666-6666-666666666666', 'usr-22222222-2222-2222-2222-222222222222', 'rec-11111111-1111-1111-1111-111111111111', 'recipe', DATE_SUB(NOW(), INTERVAL 60 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY)),
('lik-77777777-7777-7777-7777-777777777777', 'usr-55555555-5555-5555-5555-555555555555', 'rec-11111111-1111-1111-1111-111111111111', 'recipe', DATE_SUB(NOW(), INTERVAL 50 DAY), DATE_SUB(NOW(), INTERVAL 50 DAY)),
('lik-88888888-8888-8888-8888-888888888888', 'usr-66666666-6666-6666-6666-666666666666', 'rec-11111111-1111-1111-1111-111111111111', 'recipe', DATE_SUB(NOW(), INTERVAL 14 DAY), DATE_SUB(NOW(), INTERVAL 14 DAY)),
('lik-99999999-9999-9999-9999-999999999999', 'usr-33333333-3333-3333-3333-333333333333', 'rec-55555555-5555-5555-5555-555555555555', 'recipe', DATE_SUB(NOW(), INTERVAL 12 DAY), DATE_SUB(NOW(), INTERVAL 12 DAY)),
('lik-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'usr-44444444-4444-4444-4444-444444444444', 'rec-55555555-5555-5555-5555-555555555555', 'recipe', DATE_SUB(NOW(), INTERVAL 8 DAY), DATE_SUB(NOW(), INTERVAL 8 DAY)),
('lik-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'usr-44444444-4444-4444-4444-444444444444', 'rec-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'recipe', DATE_SUB(NOW(), INTERVAL 1 DAY), DATE_SUB(NOW(), INTERVAL 1 DAY)),
('lik-cccccccc-cccc-cccc-cccc-cccccccccccc', 'usr-66666666-6666-6666-6666-666666666666', 'tip-33333333-3333-3333-3333-333333333333', 'tip', DATE_SUB(NOW(), INTERVAL 3 DAY), DATE_SUB(NOW(), INTERVAL 3 DAY));

INSERT INTO `comments` (`id`, `user_id`, `target_id`, `target_type`, `content`, `is_banned`, `created_at`, `updated_at`) VALUES
('cmt-11111111-1111-1111-1111-111111111111', 'usr-44444444-4444-4444-4444-444444444444', 'rec-22222222-2222-2222-2222-222222222222', 'recipe', 'Made this last night — the pasta water trick made all the difference. No scrambled eggs!', 0, DATE_SUB(NOW(), INTERVAL 75 DAY), DATE_SUB(NOW(), INTERVAL 75 DAY)),
('cmt-22222222-2222-2222-2222-222222222222', 'usr-33333333-3333-3333-3333-333333333333', 'rec-22222222-2222-2222-2222-222222222222', 'recipe', 'Any substitute for guanciale? Pancetta worked but it was not quite the same.', 0, DATE_SUB(NOW(), INTERVAL 55 DAY), DATE_SUB(NOW(), INTERVAL 55 DAY)),
('cmt-33333333-3333-3333-3333-333333333333', 'usr-11111111-1111-1111-1111-111111111111', 'cts-11111111-1111-1111-1111-111111111111', 'contest', 'Good luck to everyone entering — we cannot wait to see your dishes!', 0, DATE_SUB(NOW(), INTERVAL 22 DAY), DATE_SUB(NOW(), INTERVAL 22 DAY)),
('cmt-44444444-4444-4444-4444-444444444444', 'usr-22222222-2222-2222-2222-222222222222', 'cts-11111111-1111-1111-1111-111111111111', 'contest', 'Just submitted my Beef Wellington. The prize list this year is incredible.', 0, DATE_SUB(NOW(), INTERVAL 18 DAY), DATE_SUB(NOW(), INTERVAL 18 DAY)),
-- BÌNH LUẬN BỊ KHOÁ: quản trị viên đã ẩn vì spam. Dùng để thử bộ lọc kiểm duyệt.
('cmt-55555555-5555-5555-5555-555555555555', 'usr-88888888-8888-8888-8888-888888888888', 'rec-11111111-1111-1111-1111-111111111111', 'recipe', 'BUY CHEAP KNIVES AT bestknives-deals dot example — 90% OFF TODAY ONLY!!!', 1, DATE_SUB(NOW(), INTERVAL 32 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY));

-- =============================================================================
-- 9. MẸO NẤU ĂN (Tips)
--    Tips KHÔNG có nội dung thu phí: mọi người đều đọc được bài đã xuất bản,
--    chỉ việc ĐĂNG bài mới yêu cầu gói trả phí.
--
--    THỜI GIAN: huy hiệu "New" của Tips chỉ hiện với bài dưới 14 ngày tuổi. Ở
--    bản cũ mọi tip đều là NOW() nên bài nào cũng "New" -> huy hiệu vô nghĩa.
--    Nay có bài 120 ngày, 45 ngày (không New) và bài 5 / 2 ngày (New).
-- =============================================================================
INSERT INTO `tips` (`id`, `user_id`, `title`, `slug`, `content`, `thumbnail_url`, `status`, `is_featured`, `created_at`, `updated_at`, `deleted_at`) VALUES
('tip-11111111-1111-1111-1111-111111111111', 'usr-11111111-1111-1111-1111-111111111111', 'Stop garlic from burning in a hot pan', 'stop-garlic-from-burning', 'Add garlic to the pan after the onions have softened, not before.\n\nGarlic contains far less water than onion, so it scorches in under a minute at the heat you need for a proper sear. Burnt garlic turns bitter and there is no rescuing a sauce once it does.\n\nIf a recipe insists on garlic first, drop the heat to medium and keep it moving.', '/images/recipes/carbonara.jpg', 'published', 1, DATE_SUB(NOW(), INTERVAL 45 DAY), DATE_SUB(NOW(), INTERVAL 40 DAY), NULL),
('tip-22222222-2222-2222-2222-222222222222', 'usr-22222222-2222-2222-2222-222222222222', 'Salt your pasta water like the sea', 'salt-pasta-water-like-the-sea', 'Use roughly 10 grams of salt per litre of water.\n\nPasta absorbs water as it cooks, and that is your only chance to season the pasta itself rather than just the sauce. Under-salted water is the single most common reason home-cooked pasta tastes flat.', NULL, 'published', 0, DATE_SUB(NOW(), INTERVAL 120 DAY), DATE_SUB(NOW(), INTERVAL 100 DAY), NULL),
('tip-33333333-3333-3333-3333-333333333333', 'usr-33333333-3333-3333-3333-333333333333', 'Dry your tofu before it ever hits the pan', 'dry-tofu-before-frying', 'Press firm tofu between two plates with a weight on top for 20 minutes.\n\nWater is what stops tofu browning — it steams instead of frying. Pressed tofu takes on colour in half the time and holds marinade far better.', '/images/recipes/quinoa.jpg', 'published', 0, DATE_SUB(NOW(), INTERVAL 5 DAY), DATE_SUB(NOW(), INTERVAL 5 DAY), NULL),
('tip-44444444-4444-4444-4444-444444444444', 'usr-55555555-5555-5555-5555-555555555555', 'Draft: reviving stale bread', 'draft-reviving-stale-bread', 'Still testing oven temperatures for this one before publishing.', NULL, 'draft', 0, DATE_SUB(NOW(), INTERVAL 2 DAY), DATE_SUB(NOW(), INTERVAL 2 DAY), NULL),
-- ĐÃ XOÁ MỀM: tác giả đã gỡ bài. Không được xuất hiện ở bất kỳ danh sách nào.
('tip-55555555-5555-5555-5555-555555555555', 'usr-22222222-2222-2222-2222-222222222222', 'Withdrawn: microwaving rice safely', 'withdrawn-microwaving-rice-safely', 'Removed by the author after a reader pointed out the reheating advice was unsafe.', NULL, 'published', 0, DATE_SUB(NOW(), INTERVAL 70 DAY), DATE_SUB(NOW(), INTERVAL 31 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY));

-- tip-1 gắn HAI danh mục để minh hoạ quan hệ nhiều-nhiều phía Tips.
INSERT INTO `tip_categories` (`tip_id`, `category_id`, `created_at`, `updated_at`)
SELECT t.tid, c.id, NOW(), NOW() FROM (
  SELECT 'tip-11111111-1111-1111-1111-111111111111' tid, 'sauces-basics' slug UNION ALL
  SELECT 'tip-11111111-1111-1111-1111-111111111111', 'main-courses' UNION ALL
  SELECT 'tip-22222222-2222-2222-2222-222222222222', 'pasta-rice'   UNION ALL
  SELECT 'tip-33333333-3333-3333-3333-333333333333', 'vegan'        UNION ALL
  SELECT 'tip-33333333-3333-3333-3333-333333333333', 'vegetarian'   UNION ALL
  SELECT 'tip-44444444-4444-4444-4444-444444444444', 'baking'       UNION ALL
  SELECT 'tip-55555555-5555-5555-5555-555555555555', 'pasta-rice'
) t JOIN `categories` c ON c.slug = t.slug;

-- =============================================================================
-- 10. CUỘC THI
--     status         = giai đoạn cuộc thi (upcoming | ongoing | closed)
--     publish_status = trạng thái biên tập (draft | published)
--     Hai cột KHÁC NHAU: một cuộc thi đã kết thúc vẫn là bài đã xuất bản.
--
--     Ảnh trỏ đúng ba tệp có thật trong public/images/contests.
-- =============================================================================
INSERT INTO `contests` (`id`, `title`, `slug`, `description`, `type`, `scale`, `status`, `publish_status`, `start_date`, `end_date`, `location`, `rules`, `prize_details`, `thumbnail_url`, `is_featured`, `is_banned`, `ban_reason`, `author_id`, `created_at`, `updated_at`, `deleted_at`) VALUES
('cts-11111111-1111-1111-1111-111111111111', 'MasterChef 2026 Championship', 'masterchef-2026-championship', 'Cuộc thi ẩm thực đỉnh cao quy mô toàn quốc nhằm tìm kiếm tài năng đầu bếp triển vọng nhất năm 2026.', 'online', 'large', 'ongoing', 'published', DATE_SUB(NOW(), INTERVAL 20 DAY), DATE_ADD(NOW(), INTERVAL 40 DAY), NULL, 'Thí sinh chuẩn bị 1 món ăn chính, chụp ảnh thành phẩm chất lượng cao và trình bày quy trình chế biến chi tiết.', 'Giải Nhất: Cúp Vàng MasterChef + 10,000 USD.\nGiải Nhì: 5,000 USD.\nGiải Ba: 2,000 USD.', '/images/contests/masterchef-2026.png', 1, 0, NULL, 'usr-11111111-1111-1111-1111-111111111111', DATE_SUB(NOW(), INTERVAL 25 DAY), DATE_SUB(NOW(), INTERVAL 3 DAY), NULL),
-- Sắp đóng đăng ký (còn 5 ngày) - dùng để thử nhãn "Closing soon" và sort=closing_soon.
('cts-22222222-2222-2222-2222-222222222222', 'Thử Thách Món Chay Mùa Hè', 'thu-thach-mon-chay-mua-he', 'Sáng tạo các món chay thanh mát, giải nhiệt cho mùa hè oi bức. Dành cho mọi đối tượng.', 'online', 'small', 'ongoing', 'published', DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_ADD(NOW(), INTERVAL 5 DAY), NULL, 'Chỉ cần nộp hình ảnh, video chế biến và công thức chi tiết.', 'Giải nhất: 50 Triệu VNĐ + Bộ dụng cụ bếp cao cấp', '/images/contests/vegan-summer.png', 0, 0, NULL, 'usr-22222222-2222-2222-2222-222222222222', DATE_SUB(NOW(), INTERVAL 35 DAY), DATE_SUB(NOW(), INTERVAL 35 DAY), NULL),
-- Đã kết thúc -> có dữ liệu trao giải ở mục 11 (đủ ba hạng, khớp với prize_details).
('cts-33333333-3333-3333-3333-333333333333', 'Vua Đầu Bếp Nhí 2026', 'vua-dau-bep-nhi-2026', 'Cuộc thi nấu ăn sáng tạo dành cho các tài năng trẻ.', 'offline', 'large', 'closed', 'published', DATE_SUB(NOW(), INTERVAL 120 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY), 'Hà Nội, Việt Nam', 'Thí sinh dưới 16 tuổi, có người giám hộ đi kèm.', 'Giải Nhất: Cúp Vàng + 20.000.000 VNĐ.\nGiải Nhì: Bằng Khen + 10.000.000 VNĐ.\nGiải Ba: Bằng Khen + 5.000.000 VNĐ.', '/images/contests/kid-masterchef-2026.png', 0, 0, NULL, 'usr-11111111-1111-1111-1111-111111111111', DATE_SUB(NOW(), INTERVAL 130 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY), NULL),
-- Sắp diễn ra, chưa xuất bản: chỉ tác giả và admin nhìn thấy.
('cts-44444444-4444-4444-4444-444444444444', 'Autumn Pastry Championship', 'autumn-pastry-championship', 'Bản nháp cho mùa giải bánh ngọt mùa thu - chưa công bố.', 'offline', 'medium', 'upcoming', 'draft', DATE_ADD(NOW(), INTERVAL 60 DAY), DATE_ADD(NOW(), INTERVAL 90 DAY), 'London, UK', 'Đang hoàn thiện thể lệ.', 'Đang thương thảo nhà tài trợ.', NULL, 0, 0, NULL, 'usr-22222222-2222-2222-2222-222222222222', DATE_SUB(NOW(), INTERVAL 8 DAY), DATE_SUB(NOW(), INTERVAL 8 DAY), NULL),
-- BỊ KHOÁ bởi quản trị viên: is_banned = 1 kèm lý do. Dùng để thử nút Ban/Unban
-- và để kiểm chứng cuộc thi bị khoá không lọt ra danh sách công khai.
('cts-55555555-5555-5555-5555-555555555555', 'Ultimate Deep Fry Challenge', 'ultimate-deep-fry-challenge', 'Cuộc thi do thành viên tự mở, nội dung vi phạm quy định an toàn.', 'online', 'medium', 'ongoing', 'published', DATE_SUB(NOW(), INTERVAL 14 DAY), DATE_ADD(NOW(), INTERVAL 16 DAY), NULL, 'Không có giới hạn về nhiệt độ dầu hay thiết bị bảo hộ.', 'Chưa công bố.', NULL, 0, 1, 'Thể lệ khuyến khích thao tác chiên ngập dầu không an toàn và không nêu bất kỳ yêu cầu bảo hộ nào. Đã khoá cho tới khi tác giả sửa lại phần thể lệ.', 'usr-55555555-5555-5555-5555-555555555555', DATE_SUB(NOW(), INTERVAL 15 DAY), DATE_SUB(NOW(), INTERVAL 6 DAY), NULL),
-- ĐÃ XOÁ MỀM: tác giả tự gỡ trước khi cuộc thi bắt đầu.
('cts-66666666-6666-6666-6666-666666666666', 'Cancelled: Winter Soup Cook-Off', 'cancelled-winter-soup-cook-off', 'Huỷ vì trùng lịch với giải mùa đông của nhà tài trợ.', 'offline', 'small', 'upcoming', 'published', DATE_SUB(NOW(), INTERVAL 20 DAY), DATE_SUB(NOW(), INTERVAL 5 DAY), 'Brno, Czechia', 'Đã huỷ.', 'Đã huỷ.', NULL, 0, 0, NULL, 'usr-33333333-3333-3333-3333-333333333333', DATE_SUB(NOW(), INTERVAL 50 DAY), DATE_SUB(NOW(), INTERVAL 45 DAY), DATE_SUB(NOW(), INTERVAL 44 DAY));

INSERT INTO `contest_categories` (`contest_id`, `category_id`, `created_at`, `updated_at`)
SELECT x.cid, c.id, NOW(), NOW() FROM (
  SELECT 'cts-11111111-1111-1111-1111-111111111111' cid, 'main-courses' slug UNION ALL
  SELECT 'cts-22222222-2222-2222-2222-222222222222', 'vegan'    UNION ALL
  SELECT 'cts-33333333-3333-3333-3333-333333333333', 'desserts' UNION ALL
  SELECT 'cts-44444444-4444-4444-4444-444444444444', 'baking'   UNION ALL
  SELECT 'cts-55555555-5555-5555-5555-555555555555', 'seafood'  UNION ALL
  SELECT 'cts-66666666-6666-6666-6666-666666666666', 'soups'
) x JOIN `categories` c ON c.slug = x.slug;

-- =============================================================================
-- 11. BÀI DỰ THI & TRAO GIẢI
--     Quy tắc: MỘT người chỉ có MỘT bài CHƯA XOÁ trong mỗi cuộc thi.
--     Bài mới luôn ở 'pending'; chỉ admin chuyển sang approved/rejected.
--
--     QUYỀN NỘP BÀI: chỉ Premium/VIP. Bản seed cũ để hai tài khoản Free
--     (john_doe, emma_lee) vừa có bài dự thi vừa đứng tên người thắng giải -
--     dữ liệu mẫu tự mâu thuẫn với chính quy tắc mà phần mềm đang chặn. Nay mọi
--     bài dự thi và mọi người thắng giải đều thuộc về Premium hoặc VIP.
--
--     Ảnh bài dự thi trỏ về ảnh có thật trong public/images; thư mục
--     public/uploads/contest-entries chỉ chứa tệp do người dùng tải lên lúc chạy.
-- =============================================================================
INSERT INTO `contest_submissions` (`id`, `contest_id`, `user_id`, `title`, `content`, `image_url`, `status`, `created_at`, `updated_at`, `deleted_at`) VALUES
-- MasterChef 2026 (đang diễn ra)
('sub-11111111-1111-1111-1111-111111111111', 'cts-11111111-1111-1111-1111-111111111111', 'usr-22222222-2222-2222-2222-222222222222', 'Bò Wellington Sốt Nấm Truffle', 'Món ăn kết hợp giữa thăn bò Úc bọc nấm Truffle và vỏ bánh ngàn lớp giòn rụm, nướng chuẩn ở 180°C.', '/images/recipes/wagyu.jpg', 'approved', DATE_SUB(NOW(), INTERVAL 18 DAY), DATE_SUB(NOW(), INTERVAL 17 DAY), NULL),
('sub-22222222-2222-2222-2222-222222222222', 'cts-11111111-1111-1111-1111-111111111111', 'usr-33333333-3333-3333-3333-333333333333', 'Cá Hồi Áp Chảo Sốt Bơ Chanh', 'Cá hồi Na Uy giữ nguyên độ mềm mọng, ăn kèm măng tây nướng và sốt bơ chanh béo ngậy.', '/images/recipes/quinoa.jpg', 'approved', DATE_SUB(NOW(), INTERVAL 15 DAY), DATE_SUB(NOW(), INTERVAL 14 DAY), NULL),
('sub-33333333-3333-3333-3333-333333333333', 'cts-11111111-1111-1111-1111-111111111111', 'usr-55555555-5555-5555-5555-555555555555', 'Tagliatelle al Ragù Bolognese', 'Ragù ninh 4 tiếng theo công thức gia truyền vùng Emilia-Romagna.', NULL, 'pending', DATE_SUB(NOW(), INTERVAL 2 DAY), DATE_SUB(NOW(), INTERVAL 2 DAY), NULL),
-- ĐÃ XOÁ MỀM: usr-3333 nộp bài, tự rút, rồi nộp lại (chính là sub-2222 ở trên).
-- Đây là lý do bảng KHÔNG đặt UNIQUE(contest_id, user_id) ở tầng DB - dòng đã
-- xoá mềm vẫn chiếm chỗ trong ràng buộc UNIQUE và sẽ chặn lần nộp lại.
('sub-99999999-9999-9999-9999-999999999999', 'cts-11111111-1111-1111-1111-111111111111', 'usr-33333333-3333-3333-3333-333333333333', 'Cá Hồi Nướng Giấy Bạc (bản rút)', 'Bản nộp đầu tiên, tác giả tự rút để thay bằng bài áp chảo.', NULL, 'pending', DATE_SUB(NOW(), INTERVAL 19 DAY), DATE_SUB(NOW(), INTERVAL 16 DAY), DATE_SUB(NOW(), INTERVAL 16 DAY)),
-- Thử Thách Món Chay (đang diễn ra)
('sub-44444444-4444-4444-4444-444444444444', 'cts-22222222-2222-2222-2222-222222222222', 'usr-33333333-3333-3333-3333-333333333333', 'Gỏi Cuốn Chay Sốt Me', 'Rau củ theo mùa cuốn bánh tráng, chấm sốt me chua ngọt.', '/images/recipes/bruschetta.jpg', 'approved', DATE_SUB(NOW(), INTERVAL 25 DAY), DATE_SUB(NOW(), INTERVAL 24 DAY), NULL),
('sub-55555555-5555-5555-5555-555555555555', 'cts-22222222-2222-2222-2222-222222222222', 'usr-55555555-5555-5555-5555-555555555555', 'Risotto Nấm Chay', 'Risotto nấu với nước dùng nấm hương và dầu ô liu thay bơ.', NULL, 'rejected', DATE_SUB(NOW(), INTERVAL 22 DAY), DATE_SUB(NOW(), INTERVAL 21 DAY), NULL),
-- Vua Đầu Bếp Nhí (đã kết thúc) -> nguồn cho bảng trao giải.
-- Cả ba bài đều của thành viên Premium/VIP, đúng ma trận quyền.
('sub-66666666-6666-6666-6666-666666666666', 'cts-33333333-3333-3333-3333-333333333333', 'usr-33333333-3333-3333-3333-333333333333', 'Món Phở Cuộn Tôm Hùm Sáng Tạo', 'Bài thi kết hợp giữa văn hóa ẩm thực truyền thống và kỹ thuật hiện đại.', '/images/recipes/wagyu.jpg', 'approved', DATE_SUB(NOW(), INTERVAL 90 DAY), DATE_SUB(NOW(), INTERVAL 90 DAY), NULL),
('sub-77777777-7777-7777-7777-777777777777', 'cts-33333333-3333-3333-3333-333333333333', 'usr-55555555-5555-5555-5555-555555555555', 'Bánh Bột Lọc Nhân Nấm Mèo', 'Bài thi thuần chay thanh tịnh, vỏ bánh trong và dai.', '/images/recipes/bruschetta.jpg', 'approved', DATE_SUB(NOW(), INTERVAL 88 DAY), DATE_SUB(NOW(), INTERVAL 88 DAY), NULL),
('sub-88888888-8888-8888-8888-888888888888', 'cts-33333333-3333-3333-3333-333333333333', 'usr-22222222-2222-2222-2222-222222222222', 'Chè Trôi Nước Ngũ Sắc', 'Nhân đậu xanh sên tay, vỏ nếp nhuộm màu hoàn toàn từ rau củ.', '/images/recipes/carbonara.jpg', 'approved', DATE_SUB(NOW(), INTERVAL 85 DAY), DATE_SUB(NOW(), INTERVAL 85 DAY), NULL);

-- Ba hạng giải, khớp với prize_details của cts-3. Mỗi người thắng đều là
-- Premium (usr-3333, usr-5555) hoặc VIP (usr-2222).
INSERT INTO `contest_winners` (`id`, `contest_id`, `user_id`, `submission_id`, `rank`, `prize`, `created_at`, `updated_at`) VALUES
('win-11111111-1111-1111-1111-111111111111', 'cts-33333333-3333-3333-3333-333333333333', 'usr-33333333-3333-3333-3333-333333333333', 'sub-66666666-6666-6666-6666-666666666666', 1, 'Cúp Vàng + 20.000.000 VNĐ', DATE_SUB(NOW(), INTERVAL 55 DAY), DATE_SUB(NOW(), INTERVAL 55 DAY)),
('win-22222222-2222-2222-2222-222222222222', 'cts-33333333-3333-3333-3333-333333333333', 'usr-55555555-5555-5555-5555-555555555555', 'sub-77777777-7777-7777-7777-777777777777', 2, 'Bằng Khen + 10.000.000 VNĐ', DATE_SUB(NOW(), INTERVAL 55 DAY), DATE_SUB(NOW(), INTERVAL 55 DAY)),
('win-33333333-3333-3333-3333-333333333333', 'cts-33333333-3333-3333-3333-333333333333', 'usr-22222222-2222-2222-2222-222222222222', 'sub-88888888-8888-8888-8888-888888888888', 3, 'Bằng Khen + 5.000.000 VNĐ', DATE_SUB(NOW(), INTERVAL 55 DAY), DATE_SUB(NOW(), INTERVAL 55 DAY));

-- =============================================================================
-- 12. HỖ TRỢ & VẬN HÀNH (faqs, contacts, daily_limits)
-- =============================================================================
-- LƯU Ý: faqs.author_id là CHAR(36) trong khi users.id là CHAR(100). Các id
-- người dùng ở trên dài 40 ký tự nên KHÔNG gán được vào cột này mà không bị cắt
-- chuỗi và vỡ khoá ngoại. Vì vậy FAQ mẫu để author_id = NULL (câu hỏi do ban
-- biên tập soạn). Xem mục "Remaining" trong báo cáo.
--
-- status  : pending | answered | hidden  (hidden = admin ẩn khỏi trang FAQ)
-- is_active: 0 = ngừng hiển thị nhưng vẫn giữ lại để tra cứu nội bộ.
INSERT INTO `faqs` (`id`, `question`, `answer`, `category`, `is_active`, `author_id`, `status`, `created_at`, `updated_at`) VALUES
('faq-1111-1111-1111-111111111111', 'How do I upgrade my membership?', 'Open Profile → Subscription and choose a plan. Payment is handled by Stripe and your new tier is active immediately after checkout.', 'membership', 1, NULL, 'answered', DATE_SUB(NOW(), INTERVAL 200 DAY), DATE_SUB(NOW(), INTERVAL 200 DAY)),
('faq-2222-2222-2222-222222222222', 'Why can I not see some recipes?', 'Recipes marked Premium or VIP require a paid plan. The title, photo and timings are always visible; the ingredients and steps are reserved for members.', 'recipes', 1, NULL, 'answered', DATE_SUB(NOW(), INTERVAL 180 DAY), DATE_SUB(NOW(), INTERVAL 60 DAY)),
('faq-3333-3333-3333-333333333333', 'Who can enter a contest?', 'Any Premium or VIP member can submit one entry per contest, up until the contest deadline. Guests and Free members can read every entry.', 'contests', 1, NULL, 'answered', DATE_SUB(NOW(), INTERVAL 90 DAY), DATE_SUB(NOW(), INTERVAL 90 DAY)),
('faq-4444-4444-4444-444444444444', 'Can I edit my contest entry after submitting?', 'Yes — you can keep editing your entry until the contest closes. After that only an administrator can change it.', 'contests', 1, NULL, 'answered', DATE_SUB(NOW(), INTERVAL 40 DAY), DATE_SUB(NOW(), INTERVAL 40 DAY)),
('faq-5555-5555-5555-555555555555', 'Do you ship the prizes internationally?', NULL, 'contests', 1, NULL, 'pending', DATE_SUB(NOW(), INTERVAL 6 DAY), DATE_SUB(NOW(), INTERVAL 6 DAY)),
-- ĐÃ ẨN: câu hỏi hợp lệ nhưng câu trả lời đang chờ bộ phận pháp lý duyệt lại.
('faq-6666-6666-6666-666666666666', 'Can I republish your recipes on my own blog?', 'Not without written permission. Contact the editorial team first — this answer is being reviewed by legal and is hidden in the meantime.', 'general', 1, NULL, 'hidden', DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 12 DAY)),
-- NGỪNG HIỂN THỊ: nội dung đã lỗi thời (chương trình khuyến mãi cũ) nhưng vẫn
-- giữ lại để tra cứu; is_active = 0.
('faq-7777-7777-7777-777777777777', 'Is the 2025 launch discount still available?', 'The launch discount ended on 31 December 2025. Current pricing is shown on the Membership page.', 'membership', 0, NULL, 'answered', DATE_SUB(NOW(), INTERVAL 300 DAY), DATE_SUB(NOW(), INTERVAL 150 DAY));

INSERT INTO `contacts` (`id`, `user_id`, `full_name`, `email`, `phone`, `subject`, `message`, `status`, `created_at`, `updated_at`) VALUES
('con-11111111-1111-1111-1111-111111111111', 'usr-44444444-4444-4444-4444-444444444444', 'John Doe', 'john.doe@example.com', NULL, 'Billing question', 'My Premium plan expired but I was still charged. Could you check the invoice?', 'pending', DATE_SUB(NOW(), INTERVAL 3 DAY), DATE_SUB(NOW(), INTERVAL 3 DAY)),
('con-22222222-2222-2222-2222-222222222222', NULL, 'Nguyen Van A', 'nguyenvana@example.com', '+84 912 345 678', 'Partnership enquiry', 'We would like to sponsor the next cooking contest. Who should we speak to?', 'read', DATE_SUB(NOW(), INTERVAL 10 DAY), DATE_SUB(NOW(), INTERVAL 8 DAY)),
('con-33333333-3333-3333-3333-333333333333', 'usr-66666666-6666-6666-6666-666666666666', 'Emma Lee', 'emma.lee@example.com', NULL, 'Recipe suggestion', 'Please add more gluten-free baking recipes!', 'replied', DATE_SUB(NOW(), INTERVAL 25 DAY), DATE_SUB(NOW(), INTERVAL 20 DAY)),
-- ĐÃ ĐÓNG: xử lý xong và không cần theo dõi thêm.
('con-44444444-4444-4444-4444-444444444444', 'usr-33333333-3333-3333-3333-333333333333', 'Sara Smith', 'sara.smith@example.com', NULL, 'Duplicate account', 'I signed up twice by mistake — please remove the second account.', 'closed', DATE_SUB(NOW(), INTERVAL 60 DAY), DATE_SUB(NOW(), INTERVAL 52 DAY));

-- Hạn mức hành động trong ngày (free:0 / premium:1 / vip:3 cuộc thi mỗi ngày).
INSERT INTO `daily_limits` (`id`, `user_id`, `action_type`, `count`, `date`, `created_at`, `updated_at`) VALUES
('dly-11111111-1111-1111-1111-111111111111', 'usr-22222222-2222-2222-2222-222222222222', 'contest_create', 1, CURDATE(), NOW(), NOW()),
('dly-22222222-2222-2222-2222-222222222222', 'usr-33333333-3333-3333-3333-333333333333', 'comment', 3, CURDATE(), NOW(), NOW()),
('dly-33333333-3333-3333-3333-333333333333', 'usr-44444444-4444-4444-4444-444444444444', 'faq_ask', 1, CURDATE(), NOW(), NOW());

-- =============================================================================
-- 13. KIỂM TRA NHANH SAU KHI NẠP
--     Chạy cùng tệp; nếu số liệu lệch nghĩa là có INSERT nào đó đã thất bại.
-- =============================================================================
SELECT 'users' AS `table`, COUNT(*) AS rows_inserted FROM `users`
UNION ALL SELECT 'user_profiles', COUNT(*) FROM `user_profiles`
UNION ALL SELECT 'membership_plans', COUNT(*) FROM `membership_plans`
UNION ALL SELECT 'user_subscriptions', COUNT(*) FROM `user_subscriptions`
UNION ALL SELECT 'categories (from migration)', COUNT(*) FROM `categories`
UNION ALL SELECT 'ingredients', COUNT(*) FROM `ingredients`
UNION ALL SELECT 'recipes', COUNT(*) FROM `recipes`
UNION ALL SELECT 'recipe_categories', COUNT(*) FROM `recipe_categories`
UNION ALL SELECT 'recipe_ingredients', COUNT(*) FROM `recipe_ingredients`
UNION ALL SELECT 'recipe_steps', COUNT(*) FROM `recipe_steps`
UNION ALL SELECT 'recipe_images', COUNT(*) FROM `recipe_images`
UNION ALL SELECT 'tips', COUNT(*) FROM `tips`
UNION ALL SELECT 'tip_categories', COUNT(*) FROM `tip_categories`
UNION ALL SELECT 'contests', COUNT(*) FROM `contests`
UNION ALL SELECT 'contest_categories', COUNT(*) FROM `contest_categories`
UNION ALL SELECT 'contest_submissions', COUNT(*) FROM `contest_submissions`
UNION ALL SELECT 'contest_winners', COUNT(*) FROM `contest_winners`
UNION ALL SELECT 'saved_recipes', COUNT(*) FROM `saved_recipes`
UNION ALL SELECT 'user_follows', COUNT(*) FROM `user_follows`
UNION ALL SELECT 'likes', COUNT(*) FROM `likes`
UNION ALL SELECT 'comments', COUNT(*) FROM `comments`
UNION ALL SELECT 'faqs', COUNT(*) FROM `faqs`
UNION ALL SELECT 'contacts', COUNT(*) FROM `contacts`
UNION ALL SELECT 'daily_limits', COUNT(*) FROM `daily_limits`
UNION ALL SELECT 'roles', COUNT(*) FROM `roles`
UNION ALL SELECT 'permissions', COUNT(*) FROM `permissions`;

-- Cột is_premium PHẢI luôn khớp với required_plan_id. Truy vấn này phải trả về 0 dòng.
SELECT id, title, is_premium, required_plan_id
FROM `recipes`
WHERE (required_plan_id IS NULL AND is_premium = 1)
   OR (required_plan_id IS NOT NULL AND is_premium = 0);

-- Mọi bài dự thi PHẢI thuộc về thành viên Premium hoặc VIP. Phải trả về 0 dòng.
SELECT s.id, s.title, u.username, u.role
FROM `contest_submissions` s
JOIN `users` u ON u.id = s.user_id
WHERE u.role NOT IN ('premium', 'vip', 'admin');

-- Mọi người thắng giải PHẢI có bài dự thi tương ứng trong ĐÚNG cuộc thi đó
-- (contest_winners.submission_id không có khoá ngoại). Phải trả về 0 dòng.
SELECT w.id, w.`rank`
FROM `contest_winners` w
LEFT JOIN `contest_submissions` s
  ON s.id = w.submission_id AND s.contest_id = w.contest_id AND s.user_id = w.user_id
WHERE s.id IS NULL;

-- Mọi danh mục dùng chung PHẢI có ít nhất một nội dung. Phải trả về 0 dòng.
SELECT c.slug
FROM `categories` c
WHERE NOT EXISTS (SELECT 1 FROM `recipe_categories`  rc WHERE rc.category_id  = c.id)
  AND NOT EXISTS (SELECT 1 FROM `tip_categories`     tc WHERE tc.category_id  = c.id)
  AND NOT EXISTS (SELECT 1 FROM `contest_categories` cc WHERE cc.category_id  = c.id);

-- Độ phủ các trạng thái vòng đời: mỗi dòng phải có count >= 1.
SELECT 'users.pending'              AS coverage, COUNT(*) AS n FROM `users` WHERE account_status = 'pending'
UNION ALL SELECT 'users.suspended',        COUNT(*) FROM `users` WHERE account_status = 'suspended'
UNION ALL SELECT 'subscription.cancelled', COUNT(*) FROM `user_subscriptions` WHERE status = 'cancelled'
UNION ALL SELECT 'subscription.stripe',    COUNT(*) FROM `user_subscriptions` WHERE stripe_session_id IS NOT NULL
UNION ALL SELECT 'contest.banned',         COUNT(*) FROM `contests` WHERE is_banned = 1
UNION ALL SELECT 'comment.banned',         COUNT(*) FROM `comments` WHERE is_banned = 1
UNION ALL SELECT 'faq.hidden',             COUNT(*) FROM `faqs` WHERE status = 'hidden'
UNION ALL SELECT 'faq.inactive',           COUNT(*) FROM `faqs` WHERE is_active = 0
UNION ALL SELECT 'contact.closed',         COUNT(*) FROM `contacts` WHERE status = 'closed'
UNION ALL SELECT 'recipe.deleted',         COUNT(*) FROM `recipes` WHERE deleted_at IS NOT NULL
UNION ALL SELECT 'tip.deleted',            COUNT(*) FROM `tips` WHERE deleted_at IS NOT NULL
UNION ALL SELECT 'contest.deleted',        COUNT(*) FROM `contests` WHERE deleted_at IS NOT NULL
UNION ALL SELECT 'submission.deleted',     COUNT(*) FROM `contest_submissions` WHERE deleted_at IS NOT NULL
UNION ALL SELECT 'tip.new_badge',          COUNT(*) FROM `tips` WHERE deleted_at IS NULL AND created_at >= DATE_SUB(NOW(), INTERVAL 14 DAY)
UNION ALL SELECT 'tip.not_new',            COUNT(*) FROM `tips` WHERE deleted_at IS NULL AND created_at <  DATE_SUB(NOW(), INTERVAL 14 DAY);
