'use strict';
/**
 * Dữ liệu người dùng demo.
 *
 * QUY TẮC QUAN TRỌNG (đọc trước khi sửa `role`):
 * membership.service.resolveMembership() ĐỒNG BỘ role theo gói đang có hiệu
 * lực - không có subscription còn hạn thì user bị hạ về gói mặc định (Free)
 * ngay ở request đăng nhập đầu tiên. Vì vậy:
 *
 *   role 'premium' / 'vip'  ->  BẮT BUỘC phải có subscription status='active'
 *                               và end_date ở tương lai (xem trường `plan`).
 *   role 'free'             ->  không có sub, hoặc sub đã expired/cancelled.
 *
 * Đặt sai sẽ không làm hỏng dữ liệu, nhưng bản ghi sẽ tự đổi role khi người
 * đó đăng nhập - trông như dữ liệu bị lỗi lúc trình bày.
 *
 * `plan`: null = không tạo subscription
 *         { planId, status, monthsAgo, months, autoRenew }
 *         planId 2 = Premium (9.99), 3 = VIP (24.99) - lấy từ membership_plans.
 */

// Mật khẩu chung cho MỌI tài khoản demo. Băm bằng bcrypt cost 10 đúng như
// luồng đăng ký thật (xem 20260731000007-seed-default-admin.js), nên đăng nhập
// bình thường qua /login.
const DEMO_PASSWORD = 'Demo@123456';

const users = [
  {
    key: 'olivia_hart', email: 'olivia.hart@example.com', role: 'vip',
    first: 'Olivia', last: 'Hart', city: 'Portland', country: 'United States',
    bio: 'Pastry chef turned recipe developer. I bake at 6am and photograph at noon.',
    style: 'Modern patisserie', focus: 'Desserts, laminated dough, chocolate work',
    plan: { planId: 3, status: 'active', monthsAgo: 5, months: 12, autoRenew: true }
  },
  {
    key: 'daniel_okafor', email: 'daniel.okafor@example.com', role: 'premium',
    first: 'Daniel', last: 'Okafor', city: 'Manchester', country: 'United Kingdom',
    bio: 'Former line cook. I write recipes for people who cook after a full working day.',
    style: 'West African and British home cooking',
    focus: 'One-pot dinners, stews, budget cooking',
    plan: { planId: 2, status: 'active', monthsAgo: 2, months: 6, autoRenew: true }
  },
  {
    key: 'mei_tanaka', email: 'mei.tanaka@example.com', role: 'vip',
    first: 'Mei', last: 'Tanaka', city: 'Osaka', country: 'Japan',
    bio: 'I test every recipe three times before it goes out. Knife nerd.',
    style: 'Japanese home cooking', focus: 'Rice, broths, pickles, knife skills',
    plan: { planId: 3, status: 'active', monthsAgo: 8, months: 12, autoRenew: true }
  },
  {
    key: 'lucas_ferreira', email: 'lucas.ferreira@example.com', role: 'premium',
    first: 'Lucas', last: 'Ferreira', city: 'Lisbon', country: 'Portugal',
    bio: 'Seafood is 80% of what I cook. The other 20% is bread to go with it.',
    style: 'Atlantic coastal', focus: 'Fish, shellfish, grilling',
    plan: { planId: 2, status: 'active', monthsAgo: 1, months: 3, autoRenew: false }
  },
  {
    key: 'amelia_novak', email: 'amelia.novak@example.com', role: 'free',
    first: 'Amelia', last: 'Novak', city: 'Kraków', country: 'Poland',
    bio: 'Learning to cook properly at 34. Documenting the failures too.',
    style: 'Central European comfort food', focus: 'Beginner technique, dumplings',
    plan: { planId: 2, status: 'expired', monthsAgo: 7, months: 3, autoRenew: false }
  },
  {
    key: 'noah_bennett', email: 'noah.bennett@example.com', role: 'premium',
    first: 'Noah', last: 'Bennett', city: 'Melbourne', country: 'Australia',
    bio: 'Weeknight cooking for a family of five. Everything here is repeatable.',
    style: 'Fast family cooking', focus: 'Sheet-pan dinners, meal prep',
    plan: { planId: 2, status: 'active', monthsAgo: 4, months: 12, autoRenew: true }
  },
  {
    key: 'sofia_marino', email: 'sofia.marino@example.com', role: 'free',
    first: 'Sofia', last: 'Marino', city: 'Bologna', country: 'Italy',
    bio: 'My grandmother measured nothing. I am slowly writing it all down.',
    style: 'Emilian home cooking', focus: 'Fresh pasta, ragù, regional Italian',
    plan: { planId: 2, status: 'cancelled', monthsAgo: 5, months: 2, autoRenew: false }
  },
  {
    key: 'henry_walsh', email: 'henry.walsh@example.com', role: 'free',
    first: 'Henry', last: 'Walsh', city: 'Dublin', country: 'Ireland',
    bio: 'Home baker. Sourdough, soda bread, and a lot of burnt first attempts.',
    style: 'Traditional baking', focus: 'Bread, scones, slow fermentation',
    plan: null
  },
  {
    key: 'priya_raman', email: 'priya.raman@example.com', role: 'vip',
    first: 'Priya', last: 'Raman', city: 'Chennai', country: 'India',
    bio: 'Spice blends from scratch. I will not apologise for the grinder noise.',
    style: 'South Indian', focus: 'Masalas, lentils, vegetarian cooking',
    plan: { planId: 3, status: 'active', monthsAgo: 3, months: 12, autoRenew: true }
  },
  {
    key: 'thomas_muller', email: 'thomas.muller@example.com', role: 'free',
    first: 'Thomas', last: 'Müller', city: 'Vienna', country: 'Austria',
    bio: 'Butcher for eleven years. I mostly write about meat you can afford.',
    style: 'Alpine and butchery', focus: 'Cuts, curing, roasting',
    plan: null
  },
  {
    key: 'chloe_dubois', email: 'chloe.dubois@example.com', role: 'premium',
    first: 'Chloé', last: 'Dubois', city: 'Lyon', country: 'France',
    bio: 'Sauces are the whole job. Everything else is shopping.',
    style: 'Classic French', focus: 'Mother sauces, stocks, technique',
    plan: { planId: 2, status: 'active', monthsAgo: 6, months: 12, autoRenew: true }
  },
  {
    key: 'ethan_carter', email: 'ethan.carter@example.com', role: 'free',
    first: 'Ethan', last: 'Carter', city: 'Austin', country: 'United States',
    bio: 'Grill, smoker, cast iron. If it needs an oven I hand it to my wife.',
    style: 'American barbecue', focus: 'Smoking, rubs, live fire',
    plan: null
  },
  {
    key: 'isabel_ortiz', email: 'isabel.ortiz@example.com', role: 'free',
    first: 'Isabel', last: 'Ortiz', city: 'Seville', country: 'Spain',
    bio: 'Vegetables first. Not a vegetarian, just bored of meat being the point.',
    style: 'Andalusian', focus: 'Vegetables, olive oil, cold soups',
    plan: null
  }
];

module.exports = { users, DEMO_PASSWORD };
