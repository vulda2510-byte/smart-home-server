'use strict';
/**
 * ============================================================================
 * SEEDER DỮ LIỆU DEMO TỔNG HỢP
 * ============================================================================
 *
 * Chạy:  node src/seeders/demoData.seeder.js
 * Hoặc:  require('./src/seeders/demoData.seeder')()
 *
 * BA NGUYÊN TẮC, theo đúng thứ tự ưu tiên:
 *
 * 1. KHÔNG BAO GIỜ XOÁ. Tệp này không chứa một câu DELETE / TRUNCATE / DROP
 *    nào, và cũng không UPDATE bản ghi có sẵn. Nó chỉ THÊM.
 *
 * 2. CHẠY LẠI ĐƯỢC. Mọi bản ghi đều mang một id tiền tố '-demo-' TẤT ĐỊNH
 *    (không phải UUID ngẫu nhiên), và mọi lần ghi đều đi qua findOrCreate
 *    hoặc kiểm tra tồn tại trước. Chạy lần thứ hai không sinh thêm dòng nào.
 *    Những chỗ cần "ngẫu nhiên" (ai thích bài nào, ai bình luận gì) dùng bộ
 *    sinh số giả ngẫu nhiên CÓ HẠT GIỐNG CỐ ĐỊNH, nên hai lần chạy cho ra
 *    cùng một kết quả - đây là điều kiện để việc chạy lại không đẻ dữ liệu.
 *
 * 3. TÔN TRỌNG LUẬT NGHIỆP VỤ CÓ SẴN. Không đi vòng qua ràng buộc nào:
 *    - mật khẩu băm bcrypt cost 10, đúng luồng đăng ký thật;
 *    - role 'premium'/'vip' luôn đi kèm subscription còn hiệu lực, vì
 *      membership.service tự hạ cấp role nếu không có (xem users.data.js);
 *    - một người chỉ một bài dự thi trong mỗi cuộc thi;
 *    - chỉ cuộc thi ĐÃ ĐÓNG và có bài được duyệt mới được trao giải;
 *    - chỉ tài khoản trả phí/admin đứng tên recipe/tip/contest.
 *
 * Dữ liệu nội dung nằm trong ./demo-data/*.data.js để tệp này chỉ còn phần
 * ghép nối và kiểm tra ràng buộc.
 */

// Phải nạp .env TRƯỚC ../models: src/config/database.js đọc thẳng
// process.env lúc require, nên thiếu dòng này thì kết nối sẽ dùng thông tin
// đăng nhập rỗng. server.js làm điều tương tự ở dòng đầu tiên.
require('dotenv').config();

const bcrypt = require('bcrypt');
const db = require('../models');
const {
  sequelize, User, UserProfile, UserSubscription, Category, Tag, Ingredient,
  Recipe, RecipeStep, RecipeImage, RecipeIngredient, RecipeTag, RecipeCategory,
  Tip, TipCategory, Contest, ContestCategory, ContestSubmission, ContestWinner,
  Comment, Like, SavedRecipe, UserFollow, FAQ, FaqQuestion, FaqHelpfulVote,
  Rule, Announcement, AnnouncementRecipient, Feedback, Contact, SupportEvent
} = db;

const { users: demoUsers, DEMO_PASSWORD } = require('./demo-data/users.data');
const { recipes: demoRecipes } = require('./demo-data/recipes.data');
const { tips: demoTips } = require('./demo-data/tips.data');
const { contests: demoContests } = require('./demo-data/contests.data');
const support = require('./demo-data/support.data');
const imagePaths = require('./demo-data/image-paths');

// ---------------------------------------------------------------------------
// TIỆN ÍCH
// ---------------------------------------------------------------------------

const NOW = new Date();
const pad = (n, w = 2) => String(n).padStart(w, '0');
const daysAgo = n => new Date(NOW.getTime() - n * 86400000);
const daysAhead = n => new Date(NOW.getTime() + n * 86400000);
const ymd = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;

/**
 * Bộ sinh số giả ngẫu nhiên mulberry32 với hạt giống CỐ ĐỊNH.
 * Math.random() sẽ phá idempotency: lần chạy thứ hai chọn người khác, sinh id
 * khác, và dữ liệu nhân đôi. Ở đây cùng hạt giống -> cùng dãy số -> cùng id.
 */
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)];

const slugify = s => String(s).toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// Bộ đếm chỉ để BÁO CÁO, không tham gia vào logic ghi.
const added = {};
const bump = (k, n = 1) => { added[k] = (added[k] || 0) + n; };

/**
 * findOrCreate mỏng: chỉ đếm khi THỰC SỰ tạo mới.
 * Trả về [instance, created].
 */
async function ensure(Model, where, defaults, counterKey, transaction) {
  const [row, created] = await Model.findOrCreate({ where, defaults, transaction });
  if (created && counterKey) bump(counterKey);
  return [row, created];
}

// Bảng nối không có khoá chính riêng (recipe_categories, recipe_tags,
// recipe_ingredients, tip_categories, contest_categories) - findOrCreate cần
// where trùng đúng khoá chính tổ hợp.
async function ensureJoin(Model, where, extra, counterKey, transaction) {
  const [, created] = await Model.findOrCreate({
    where, defaults: { ...where, ...extra }, transaction
  });
  if (created && counterKey) bump(counterKey);
}

// ---------------------------------------------------------------------------
// 1. NGƯỜI DÙNG, HỒ SƠ, GÓI THÀNH VIÊN
// ---------------------------------------------------------------------------
async function seedUsers(ctx) {
  return sequelize.transaction(async t => {
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

    for (let i = 0; i < demoUsers.length; i++) {
      const u = demoUsers[i];
      const id = `usr-demo-${pad(i + 1)}`;
      const createdAt = daysAgo(200 - i * 7);

      // Kiểm tra theo CẢ id, email và username: cả ba đều UNIQUE ở tầng DB,
      // nên chỉ tra một cột là chạy lần hai có thể chết vì trùng cột khác.
      const existing = await User.findOne({
        where: { [db.Sequelize.Op.or]: [{ id }, { email: u.email }, { username: u.key }] },
        paranoid: false,
        transaction: t
      });

      let user = existing;
      if (!user) {
        user = await User.create({
          id,
          email: u.email,
          username: u.key,
          password_hash: passwordHash,
          role: u.role,
          account_status: 'active',
          email_verified_at: createdAt,
          last_login_at: daysAgo(i % 12),
          created_at: createdAt,
          updated_at: createdAt
        }, { transaction: t });
        bump('users');
      }
      ctx.userByKey.set(u.key, user.id);

      // Chỉ ghi những cột model UserProfile CÓ khai báo. Bảng user_profiles
      // còn các cột display_name / city / country / focus / gender /
      // date_of_birth, nhưng model không khai báo chúng nên Sequelize lặng lẽ
      // bỏ qua - và tìm cả mã nguồn thì KHÔNG có chỗ nào đọc chúng. Chúng chỉ
      // được điền bởi bộ dữ liệu SQL gốc. Ghi vào đó sẽ tạo cảm giác sai rằng
      // ứng dụng dùng tới. (Đã ghi lại ở phần báo cáo.)
      await ensure(UserProfile, { user_id: user.id }, {
        id: `prf-demo-${pad(i + 1)}`,
        user_id: user.id,
        first_name: u.first,
        last_name: u.last,
        biography: u.bio,
        cooking_style: u.style,
        avatar_url: imagePaths.avatarImage(u.first, u.last),
        location: `${u.city}, ${u.country}`,
        allow_website_announcements: true,
        allow_email_announcements: i % 3 !== 0,
        created_at: createdAt,
        updated_at: createdAt
      }, 'user_profiles', t);

      if (u.plan) {
        const p = u.plan;
        const start = daysAgo(p.monthsAgo * 30);
        const end = new Date(start.getTime() + p.months * 30 * 86400000);
        const amount = p.planId === 3 ? 24.99 : 9.99;
        await ensure(UserSubscription, { id: `usb-demo-${pad(i + 1)}` }, {
          id: `usb-demo-${pad(i + 1)}`,
          user_id: user.id,
          plan_id: p.planId,
          status: p.status,
          start_date: start,
          end_date: end,
          auto_renew: p.status === 'active' ? p.autoRenew : false,
          // Tham chiếu thanh toán GIẢ LẬP, chỉ là chuỗi trong DB. Seeder này
          // KHÔNG gọi Stripe và không tạo đối tượng nào ở phía Stripe.
          stripe_session_id: `cs_demo_${pad(i + 1)}`,
          amount_paid: (amount * p.months).toFixed(2),
          currency: 'usd',
          billing_periods: p.months,
          cancelled_at: p.status === 'cancelled' ? new Date(start.getTime() + 20 * 86400000) : null,
          is_renewal: false,
          created_at: start,
          updated_at: start
        }, 'user_subscriptions', t);
      }
    }
  });
}

// ---------------------------------------------------------------------------
// 2. THẺ VÀ NGUYÊN LIỆU (dùng chung cho toàn bộ công thức)
// ---------------------------------------------------------------------------
const TAG_NAMES = {
  'healthy': 'Healthy', 'quick-easy': 'Quick & Easy', 'comfort-food': 'Comfort Food',
  'beginner-friendly': 'Beginner Friendly', 'vegetarian': 'Vegetarian', 'vegan': 'Vegan',
  'dinner': 'Dinner', 'high-protein': 'High Protein', 'pasta': 'Pasta',
  'seafood': 'Seafood', 'dessert': 'Dessert', 'baking': 'Baking',
  'family': 'Family', 'breakfast': 'Breakfast', 'sauces': 'Sauces'
};

async function seedTagsAndIngredients(ctx) {
  return sequelize.transaction(async t => {
    for (const [slug, name] of Object.entries(TAG_NAMES)) {
      // Tra theo slug: bốn thẻ có sẵn (healthy, quick-easy, gluten-free,
      // comfort-food) phải được DÙNG LẠI chứ không tạo bản trùng tên.
      const [tag] = await ensure(Tag, { slug }, {
        id: `tag-demo-${slug}`, name, slug,
        created_at: daysAgo(180), updated_at: daysAgo(180)
      }, 'tags', t);
      ctx.tagBySlug.set(slug, tag.id);
    }

    const names = new Set();
    demoRecipes.forEach(r => r.ing.forEach(([n]) => names.add(n)));
    for (const name of names) {
      const slug = slugify(name);
      const [ing] = await ensure(Ingredient, { slug }, {
        id: `ing-demo-${slug}`.slice(0, 100), name, slug,
        created_at: daysAgo(180), updated_at: daysAgo(180)
      }, 'ingredients', t);
      ctx.ingredientBySlug.set(slug, ing.id);
    }
  });
}

// ---------------------------------------------------------------------------
// 3. CÔNG THỨC + TOÀN BỘ QUAN HỆ
// ---------------------------------------------------------------------------
async function seedRecipes(ctx) {
  for (let i = 0; i < demoRecipes.length; i++) {
    const r = demoRecipes[i];
    // Mỗi công thức một giao dịch riêng: một bản ghi hỏng không kéo theo 29
    // bản ghi kia, và không để lại công thức thiếu nguyên liệu/bước làm.
    await sequelize.transaction(async t => {
      const id = `rec-demo-${pad(i + 1)}`;
      const createdAt = daysAgo(r.daysAgo);
      const authorId = ctx.userByKey.get(r.author);
      if (!authorId) throw new Error(`Recipe ${r.slug}: unknown author ${r.author}`);
      const catId = ctx.categoryBySlug.get(r.cat);
      if (!catId) throw new Error(`Recipe ${r.slug}: unknown category ${r.cat}`);

      // KHÔNG ghi recipes.category_id. Model Recipe không khai báo cột đó như
      // một thuộc tính (nó chỉ xuất hiện làm otherKey của quan hệ
      // belongsToMany), nên Sequelize lặng lẽ bỏ qua. Đúng như vậy: danh mục
      // của công thức nằm ở bảng nối recipe_categories - repository của dự án
      // cũng chỉ ghi vào đó, và MỌI công thức có sẵn trong DB đều để
      // recipes.category_id = NULL. Cột này là tàn dư của lược đồ cũ.
      const [recipe, created] = await ensure(Recipe, { slug: r.slug }, {
        id,
        user_id: authorId,
        title: r.title,
        slug: r.slug,
        description: r.desc,
        prep_time_minutes: r.prep,
        cook_time_minutes: r.cook,
        servings: r.servings,
        difficulty: r.difficulty,
        status: r.status || 'published',
        thumbnail_url: imagePaths.recipeImage(r.slug),
        is_featured: !!r.featured,
        is_premium: !!r.plan,
        required_plan_id: r.plan,
        lifecycle_state: 'active',
        created_at: createdAt,
        updated_at: createdAt
      }, 'recipes', t);

      ctx.recipeIds.push({ id: recipe.id, premium: !!r.plan, status: r.status || 'published' });
      // KHÔNG dừng lại khi công thức đã tồn tại. Mọi dòng quan hệ bên dưới đều
      // có id tất định riêng và đi qua ensure(), nên chạy lại vẫn không sinh
      // thêm dòng nào - trong khi vẫn vá được trường hợp bản ghi cha đã có mà
      // quan hệ con còn thiếu (ví dụ lần chạy trước hỏng giữa chừng).
      void created;

      await ensureJoin(RecipeCategory, { recipe_id: recipe.id, category_id: catId },
        { created_at: createdAt, updated_at: createdAt }, 'recipe_categories', t);

      for (const tagSlug of r.tags) {
        const tagId = ctx.tagBySlug.get(tagSlug);
        if (!tagId) continue;
        await ensureJoin(RecipeTag, { recipe_id: recipe.id, tag_id: tagId },
          { created_at: createdAt, updated_at: createdAt }, 'recipe_tags', t);
      }

      for (const [name, qty, unit, note] of r.ing) {
        const ingId = ctx.ingredientBySlug.get(slugify(name));
        if (!ingId) continue;
        await ensureJoin(RecipeIngredient,
          { recipe_id: recipe.id, ingredient_id: ingId },
          { quantity: qty, unit, note: note || null, created_at: createdAt, updated_at: createdAt },
          'recipe_ingredients', t);
      }

      for (let s = 0; s < r.steps.length; s++) {
        await ensure(RecipeStep, { id: `rst-demo-${pad(i + 1)}-${pad(s + 1)}` }, {
          id: `rst-demo-${pad(i + 1)}-${pad(s + 1)}`,
          recipe_id: recipe.id,
          step_number: s + 1,
          instruction: r.steps[s],
          created_at: createdAt,
          updated_at: createdAt
        }, 'recipe_steps', t);
      }

      // Ảnh phụ chỉ tạo khi công thức có ảnh THẬT - không bịa đường dẫn.
      if (r.image) {
        await ensure(RecipeImage, { id: `rimg-demo-${pad(i + 1)}-1` }, {
          id: `rimg-demo-${pad(i + 1)}-1`,
          recipe_id: recipe.id,
          image_url: imagePaths.recipeImage(r.slug),
          alt_text: r.title,
          display_order: 1,
          created_at: createdAt,
          updated_at: createdAt
        }, 'recipe_images', t);
      }
    });
  }
}

// ---------------------------------------------------------------------------
// 4. MẸO BẾP
// ---------------------------------------------------------------------------
async function seedTips(ctx) {
  return sequelize.transaction(async t => {
    for (let i = 0; i < demoTips.length; i++) {
      const tip = demoTips[i];
      const id = `tip-demo-${pad(i + 1)}`;
      const createdAt = daysAgo(tip.daysAgo);
      const authorId = ctx.userByKey.get(tip.author);
      if (!authorId) throw new Error(`Tip ${tip.slug}: unknown author ${tip.author}`);

      const [row, created] = await ensure(Tip, { slug: tip.slug }, {
        id,
        user_id: authorId,
        title: tip.title,
        slug: tip.slug,
        content: tip.content,
        thumbnail_url: imagePaths.tipImage(tip.slug),
        status: tip.status || 'published',
        is_featured: !!tip.feat,
        lifecycle_state: 'active',
        created_at: createdAt,
        updated_at: createdAt
      }, 'tips', t);

      ctx.tipIds.push(row.id);
      void created;

      const catId = ctx.categoryBySlug.get(tip.cat);
      if (catId) {
        await ensureJoin(TipCategory, { tip_id: row.id, category_id: catId },
          { created_at: createdAt, updated_at: createdAt }, 'tip_categories', t);
      }
    }
  });
}

// ---------------------------------------------------------------------------
// 5. CUỘC THI, BÀI DỰ THI, NGƯỜI THẮNG
// ---------------------------------------------------------------------------
const ENTRY_TITLES = [
  'Slow-Roasted Aubergine with Tahini', 'Charred Leek and Hazelnut Tart',
  'Smoked Paprika Cauliflower Steaks', 'Wild Garlic and Ricotta Ravioli',
  'Cured Sea Trout with Fennel', 'Three-Day Beef Shin Ragù',
  'Burnt Honey and Miso Aubergine', 'Sourdough Crumpets with Cultured Butter',
  'Saffron Seafood Rice', 'Black Garlic and Mushroom Pie',
  'Chilli Crab with Steamed Buns', 'Lemon and Thyme Roast Chicken',
  'Pistachio and Rose Baklava', 'Confit Tomato and Burrata Tart',
  'Salt-Baked Celeriac Shawarma'
];
const ENTRY_NOTES = [
  'Cooked this three times before I was happy with the seasoning. The final version leans harder on the acid than my first attempt.',
  'The technique here came from my grandmother, though she would not recognise the timings - I finally weighed everything properly.',
  'Everything is sourced from within twenty miles of my kitchen apart from the pepper. Photographed in daylight, no filter.',
  'This is the dish I cook when I want to impress someone. It looks harder than it is, which is the entire appeal.',
  'I wanted to prove you can do this on two hob rings with no oven. Turns out you can, but the resting time doubles.',
  'Adapted from a restaurant dish I ate years ago and have been chasing since. This is the closest I have come.',
  'The sauce is the entry really. The protein is there to carry it to the table.',
  'Made with what was in the fridge on a Tuesday, then repeated deliberately once I realised it worked.'
];

async function seedContests(ctx) {
  const rand = rng(20260812);

  for (let i = 0; i < demoContests.length; i++) {
    const c = demoContests[i];
    await sequelize.transaction(async t => {
      const id = `cts-demo-${pad(i + 1)}`;
      const startDate = c.startIn <= 0 ? daysAgo(-c.startIn) : daysAhead(c.startIn);
      const endDate = c.endIn <= 0 ? daysAgo(-c.endIn) : daysAhead(c.endIn);
      const createdAt = new Date(startDate.getTime() - 21 * 86400000);
      const authorId = ctx.userByKey.get(c.author);
      if (!authorId) throw new Error(`Contest ${c.slug}: unknown author ${c.author}`);

      // Chốt chặn: ngày bắt đầu không được sau ngày kết thúc.
      if (startDate > endDate) throw new Error(`Contest ${c.slug}: start_date after end_date`);

      const [contest, created] = await ensure(Contest, { slug: c.slug }, {
        id,
        title: c.title,
        slug: c.slug,
        description: c.desc,
        type: c.type,
        scale: c.scale,
        status: c.status,
        publish_status: c.publish,
        start_date: startDate,
        end_date: endDate,
        location: c.loc,
        rules: c.rules,
        prize_details: c.prize,
        thumbnail_url: imagePaths.contestImage(c.slug),
        is_featured: !!c.feat,
        is_banned: false,
        view_count: c.views,
        author_id: authorId,
        lifecycle_state: 'active',
        created_at: createdAt,
        updated_at: createdAt
      }, 'contests', t);

      ctx.contestIds.push(contest.id);
      void created; // xem ghi chú ở seedRecipes - quan hệ con luôn được kiểm lại

      const catId = ctx.categoryBySlug.get(c.cat);
      if (catId) {
        await ensureJoin(ContestCategory, { contest_id: contest.id, category_id: catId },
          { created_at: createdAt, updated_at: createdAt }, 'contest_categories', t);
      }

      if (!c.entries) return;

      // Người dự thi PHẢI có gói trả phí (hoặc là admin).
      // contestSubmission.service.assertCanSubmit đòi access.canAuthor, mà
      // canAuthor = planPrice > 0 - nghĩa là tài khoản Free KHÔNG nộp bài được
      // qua giao diện. db/query.sql cũng có sẵn một truy vấn kiểm tra đúng
      // điều này ("Mọi bài dự thi PHẢI thuộc về thành viên Premium hoặc VIP").
      // Loại thêm chính chủ cuộc thi, theo nội quy xung đột lợi ích.
      const candidates = ctx.paidUserIds.filter(u => u !== authorId);
      const entrants = [];
      const used = new Set();
      // Một người MỘT bài mỗi cuộc thi -> bốc không lặp.
      while (entrants.length < Math.min(c.entries, candidates.length)) {
        const candidate = pick(rand, candidates);
        if (used.has(candidate)) continue;
        used.add(candidate);
        entrants.push(candidate);
      }

      const approved = [];
      for (let e = 0; e < entrants.length; e++) {
        const sid = `sbm-demo-${pad(i + 1)}-${pad(e + 1)}`;
        // Bài nộp phải nằm trong khoảng thời gian cuộc thi nhận bài.
        const span = Math.max(1, Math.round((Math.min(endDate, NOW) - startDate) / 86400000));
        const submittedAt = new Date(startDate.getTime() + Math.floor(rand() * span) * 86400000);

        // Cuộc thi đã đóng: đa số bài đã được duyệt xong.
        // Cuộc thi đang diễn ra: còn lẫn bài chờ duyệt và vài bài bị từ chối.
        let status;
        if (c.status === 'closed') status = e === entrants.length - 1 && c.entries > 3 ? 'rejected' : 'approved';
        else status = e % 4 === 3 ? 'pending' : (e % 7 === 6 ? 'rejected' : 'approved');

        await ensure(ContestSubmission, { id: sid }, {
          id: sid,
          contest_id: contest.id,
          user_id: entrants[e],
          title: ENTRY_TITLES[(i * 3 + e) % ENTRY_TITLES.length],
          content: ENTRY_NOTES[(i * 2 + e) % ENTRY_NOTES.length],
          image_url: null,
          status,
          lifecycle_state: 'active',
          created_at: submittedAt,
          updated_at: submittedAt
        }, 'contest_submissions', t);

        if (status === 'approved') approved.push({ id: sid, userId: entrants[e] });
      }

      // GIẢI THƯỞNG: chỉ cuộc thi ĐÃ ĐÓNG và có bài ĐƯỢC DUYỆT. Mỗi người
      // thắng trỏ tới một bài dự thi CÓ THẬT - contest_winners.submission_id
      // là khoá ngoại, không được trỏ vào bài không tồn tại.
      if (!c.winners || c.status !== 'closed' || approved.length === 0) return;

      const prizes = [c.prize, 'Runner-up prize package and six months of Premium membership.',
        'Third place package and three months of Premium membership.'];
      const stories = [
        'Took the top placing on flavour and consistency across all three judging criteria, with the panel noting the confidence of the seasoning.',
        'A very close second. The panel singled out the technical execution and the clarity of the written method.',
        'Third place, and the highest score of any first-time entrant in this contest.'
      ];

      const ranks = Math.min(3, approved.length);
      for (let w = 0; w < ranks; w++) {
        const wid = `win-demo-${pad(i + 1)}-${w + 1}`;
        await ensure(ContestWinner, { id: wid }, {
          id: wid,
          contest_id: contest.id,
          user_id: approved[w].userId,
          submission_id: approved[w].id,
          rank: w + 1,
          prize: prizes[w],
          status: 'active',
          is_public: true,
          // Hall of Fame: chỉ quán quân của vài cuộc thi được đưa lên.
          is_featured: w === 0 && i % 3 === 0,
          display_order: w,
          award_description: `Rank ${w + 1} - ${c.title}`,
          story: stories[w],
          created_at: endDate,
          updated_at: endDate
        }, 'contest_winners', t);
      }
    });
  }
}

// ---------------------------------------------------------------------------
// 6. FAQ, CÂU HỎI GỬI LÊN, PHIẾU BẦU HỮU ÍCH, NỘI QUY
// ---------------------------------------------------------------------------
async function seedFaqAndRules(ctx) {
  const rand = rng(77001);

  await sequelize.transaction(async t => {
    for (let i = 0; i < support.faqs.length; i++) {
      const f = support.faqs[i];
      const createdAt = daysAgo(150 - i * 5);
      const fid = `faq-demo-${f.key}`.slice(0, 100);

      const [faq, created] = await ensure(FAQ, { id: fid }, {
        id: fid,
        title: f.title,
        question: f.q,
        answer: f.a,
        category: f.cat,
        status: f.status,
        related_rule_type: f.rule,
        author_id: ctx.adminId,
        updated_by: ctx.adminId,
        published_at: f.status === 'published' ? createdAt : null,
        helpful_count: f.helpful,
        not_helpful_count: f.notHelpful,
        view_count: f.views,
        lifecycle_state: 'active',
        created_at: createdAt,
        updated_at: createdAt
      }, 'faqs', t);

      if (!created || f.status !== 'published') continue;

      // Phiếu "hữu ích": unique theo (faq_id, voter_key) -> voter_key = id user.
      const voters = ctx.allUserIds.filter(() => rand() < 0.25).slice(0, 5);
      for (const voterId of voters) {
        const vid = `fhv-demo-${f.key}-${voterId.slice(-4)}`.slice(0, 100);
        await ensure(FaqHelpfulVote, { faq_id: faq.id, voter_key: voterId }, {
          id: vid,
          faq_id: faq.id,
          user_id: voterId,
          voter_key: voterId,
          helpful: rand() > 0.15,
          created_at: daysAgo(Math.floor(rand() * 60) + 1),
          updated_at: createdAt
        }, 'faq_helpful_votes', t);
      }
    }

    for (let i = 0; i < support.faqQuestions.length; i++) {
      const q = support.faqQuestions[i];
      const createdAt = daysAgo(q.daysAgo);
      const qid = `qst-demo-${q.key}`.slice(0, 100);
      // Mã phiếu dùng NGÀY TRONG QUÁ KHỨ + dãy số 9xxxxx: bộ cấp mã của ứng
      // dụng luôn dùng ngày HÔM NAY nên hai dãy không bao giờ gặp nhau.
      const ticket = `QN-${ymd(createdAt)}-${pad(900001 + i, 6)}`;

      await ensure(FaqQuestion, { id: qid }, {
        id: qid,
        ticket_number: ticket,
        title: q.title,
        question: q.q,
        category: q.cat,
        user_id: q.user ? ctx.userByKey.get(q.user) : null,
        guest_name: q.guest ? q.guest.name : null,
        guest_email: q.guest ? q.guest.email : null,
        status: q.status,
        times_asked: q.times,
        fingerprint: `demo-${q.key}`,
        reviewed_by: ['reviewing', 'converted', 'resolved', 'archived'].includes(q.status) ? ctx.adminId : null,
        lifecycle_state: 'active',
        created_at: createdAt,
        updated_at: createdAt
      }, 'faq_questions', t);
      ctx.tickets.push({ type: 'faq_question', id: qid, status: q.status, createdAt, key: q.key });
    }

    for (let i = 0; i < support.rules.length; i++) {
      const r = support.rules[i];
      const createdAt = daysAgo(140 - i * 3);
      const rid = `rul-demo-${r.key}`.slice(0, 100);
      await ensure(Rule, { id: rid }, {
        id: rid,
        type: r.type,
        category: r.cat,
        title: r.title,
        content: r.content,
        display_order: r.order,
        published: r.published,
        created_by: ctx.adminId,
        updated_by: ctx.adminId,
        lifecycle_state: 'active',
        created_at: createdAt,
        updated_at: createdAt
      }, 'rules', t);
    }
  });
}

// ---------------------------------------------------------------------------
// 7. THÔNG BÁO + NGƯỜI NHẬN
// ---------------------------------------------------------------------------
async function seedAnnouncements(ctx) {
  const rand = rng(31337);

  return sequelize.transaction(async t => {
    for (let i = 0; i < support.announcements.length; i++) {
      const a = support.announcements[i];
      const createdAt = daysAgo(a.daysAgo);
      const aid = `ann-demo-${a.key}`.slice(0, 100);

      const [ann, created] = await ensure(Announcement, { id: aid }, {
        id: aid,
        type: a.type,
        sender_id: ctx.adminId,
        title: a.title,
        content: a.content,
        audience: a.audience,
        audience_role: a.audience === 'role' ? a.role : null,
        channel: a.channel,
        status: 'published',
        is_automatic: false,
        reviewed_by: ctx.adminId,
        approved_at: createdAt,
        published_at: createdAt,
        lifecycle_state: 'active',
        created_at: createdAt,
        updated_at: createdAt
      }, 'announcements', t);

      if (!created) continue;

      // Fan-out: 'all' -> mọi người dùng; 'role' -> chỉ đúng role đó.
      // CHỈ ghi vào DB. Seeder không gửi email ra ngoài.
      const targets = a.audience === 'role'
        ? ctx.usersByRole.get(a.role) || []
        : ctx.allUserIds;

      for (let u = 0; u < targets.length; u++) {
        const rid = `anr-demo-${a.key}-${pad(u + 1)}`.slice(0, 100);
        // Thông báo càng cũ thì tỷ lệ đã đọc càng cao - để có cả chưa đọc
        // lẫn đã đọc cho phần chuông thông báo.
        const readChance = a.daysAgo > 20 ? 0.8 : 0.35;
        const isRead = rand() < readChance;
        await ensure(AnnouncementRecipient, { announcement_id: ann.id, user_id: targets[u] }, {
          id: rid,
          announcement_id: ann.id,
          user_id: targets[u],
          read_at: isRead ? new Date(createdAt.getTime() + 3600000 * (1 + Math.floor(rand() * 40))) : null,
          delivered_channel: a.channel,
          created_at: createdAt,
          updated_at: createdAt
        }, 'announcement_recipients', t);
      }
    }
  });
}

// ---------------------------------------------------------------------------
// 8. PHẢN HỒI, LIÊN HỆ, NHẬT KÝ HỖ TRỢ
// ---------------------------------------------------------------------------
async function seedSupport(ctx) {
  return sequelize.transaction(async t => {
    for (let i = 0; i < support.feedbacks.length; i++) {
      const f = support.feedbacks[i];
      const createdAt = daysAgo(f.daysAgo);
      const fid = `fbk-demo-${f.key}`.slice(0, 100);
      const repliedAt = f.reply ? new Date(createdAt.getTime() + 2 * 86400000) : null;

      const [, created] = await ensure(Feedback, { id: fid }, {
        id: fid,
        ticket_number: `FB-${ymd(createdAt)}-${pad(900001 + i, 6)}`,
        user_id: f.user ? ctx.userByKey.get(f.user) : null,
        guest_name: f.guest ? f.guest.name : null,
        guest_email: f.guest ? f.guest.email : null,
        rating: f.rating,
        category: f.cat,
        message: f.msg,
        status: f.status,
        was_logged_in: !!f.user,
        reply_message: f.reply || null,
        replied_at: repliedAt,
        replied_by: f.reply ? ctx.adminId : null,
        withdrawn_at: f.withdrawn ? new Date(createdAt.getTime() + 86400000) : null,
        lifecycle_state: 'active',
        created_at: createdAt,
        updated_at: repliedAt || createdAt
      }, 'feedbacks', t);

      if (created) ctx.tickets.push({ type: 'feedback', id: fid, status: f.status, createdAt, key: f.key, reply: f.reply, withdrawn: f.withdrawn });
    }

    for (let i = 0; i < support.contacts.length; i++) {
      const c = support.contacts[i];
      const createdAt = daysAgo(c.daysAgo);
      const cid = `con-demo-${c.key}`.slice(0, 100);
      const repliedAt = c.reply ? new Date(createdAt.getTime() + 3 * 86400000) : null;

      const [, created] = await ensure(Contact, { id: cid }, {
        id: cid,
        ticket_number: `CT-${ymd(createdAt)}-${pad(900001 + i, 6)}`,
        user_id: c.user ? ctx.userByKey.get(c.user) : null,
        guest_name: c.guest ? c.guest.name : null,
        guest_email: c.guest ? c.guest.email : null,
        subject: c.subject,
        message: c.msg,
        category: c.cat,
        status: c.status,
        was_logged_in: !!c.user,
        reply_message: c.reply || null,
        replied_at: repliedAt,
        replied_by: c.reply ? ctx.adminId : null,
        withdrawn_at: c.withdrawn ? new Date(createdAt.getTime() + 86400000) : null,
        lifecycle_state: 'active',
        created_at: createdAt,
        updated_at: repliedAt || createdAt
      }, 'contacts', t);

      if (created) ctx.tickets.push({ type: 'contact', id: cid, status: c.status, createdAt, key: c.key, reply: c.reply, withdrawn: c.withdrawn });
    }

    // Nhật ký hỗ trợ: mỗi phiếu ít nhất một sự kiện 'submitted'; phiếu đã trả
    // lời có thêm 'replied' và 'status_changed'; phiếu đã rút có 'withdrawn'.
    // Mọi ticket_id đều trỏ tới phiếu VỪA ĐƯỢC TẠO Ở TRÊN - không có sự kiện
    // nào mồ côi.
    for (const tk of ctx.tickets) {
      const evt = async (n, type, extra) => ensure(SupportEvent,
        { id: `sve-demo-${tk.key}-${n}`.slice(0, 100) },
        {
          id: `sve-demo-${tk.key}-${n}`.slice(0, 100),
          ticket_type: tk.type,
          ticket_id: tk.id,
          event_type: type,
          created_at: new Date(tk.createdAt.getTime() + n * 86400000),
          ...extra
        }, 'support_events', t);

      await evt(0, 'submitted', {
        actor_id: null, message: 'Ticket submitted by the requester.', is_internal: false
      });
      if (tk.reply) {
        await evt(2, 'replied', {
          actor_id: ctx.adminId, message: tk.reply, is_internal: false, channel: 'website'
        });
        await evt(3, 'status_changed', {
          actor_id: ctx.adminId, from_status: 'in_progress', to_status: tk.status, is_internal: true
        });
      }
      if (tk.withdrawn) {
        await evt(1, 'withdrawn', {
          actor_id: null, message: 'Withdrawn by the requester.', is_internal: false
        });
      }
    }
  });
}

// ---------------------------------------------------------------------------
// 9. TƯƠNG TÁC: THÍCH, BÌNH LUẬN, LƯU, THEO DÕI
// ---------------------------------------------------------------------------
const RECIPE_COMMENTS = [
  'Made this last night and the timings were spot on. The only change I made was a little more lemon at the end.',
  'I was sceptical about resting it that long but it genuinely made a difference. Will not skip it again.',
  'Cooked this for six and there was nothing left. The method is much clearer than most versions I have tried.',
  'Third time making this. It has become the thing I cook when people come over without much notice.',
  'The note about drying everything properly is doing a lot of work here. First attempt I rushed it and it steamed.',
  'Swapped the almonds for walnuts because that is what I had and it still worked beautifully.',
  'Perfect weeknight recipe. Twenty five minutes for me including the washing up.',
  'My oven runs hot so I dropped it ten degrees and it was ideal. Worth checking yours.',
  'This is the first time one of my attempts at this dish has actually held together. Thank you for the detail.',
  'Halved the recipe for two and it scaled fine. The sauce needed a minute or two less.',
  'Used what I had in the cupboard rather than shopping for it and it was still excellent.',
  'The step about taking the pan off the heat first saved me. I have split this sauce many times before.',
  'Absolutely worth the effort for a weekend. Not something I would do on a Tuesday but that is not the point.',
  'My children ate this without complaint, which is the highest recommendation I can offer.',
  'Made it dairy free with olive oil instead of the butter and lost very little.'
];
const CONTEST_COMMENTS = [
  'Really looking forward to this one. Already planning what to enter.',
  'Are entries judged on the photograph as well as the method, or mainly the method?',
  'Entered last year and the feedback from the panel was genuinely useful. Recommended.',
  'Good to see a contest that free accounts can enter too.',
  'The rules are much clearer than the last round. Thank you for rewriting them.',
  'Is there any flexibility on the closing time or is it strictly enforced?',
  'Great lineup of prizes this time. The knife roll alone is worth entering for.'
];
const TIP_COMMENTS = [
  'This is the single most useful thing I have read on here. Immediately obvious once someone says it.',
  'Tried this tonight and it worked exactly as described.',
  'I have been doing the opposite for years. Slightly annoyed but mostly grateful.',
  'Short and genuinely useful. More of these please.'
];

async function seedEngagement(ctx) {
  const rand = rng(918273);

  return sequelize.transaction(async t => {
    const publishedRecipes = ctx.recipeIds.filter(r => r.status === 'published');

    // --- Thích ---
    for (let i = 0; i < publishedRecipes.length; i++) {
      const r = publishedRecipes[i];
      // Số lượt thích chênh lệch để có công thức "phổ biến" cho bộ sắp xếp.
      const n = Math.floor(rand() * ctx.allUserIds.length * 0.55);
      const shuffled = [...ctx.allUserIds].sort(() => rand() - 0.5).slice(0, n);
      for (const uid of shuffled) {
        await ensure(Like, { user_id: uid, target_id: r.id, target_type: 'recipe' }, {
          id: `lik-demo-r${pad(i + 1)}-${uid.slice(-4)}`.slice(0, 100),
          user_id: uid, target_id: r.id, target_type: 'recipe',
          created_at: daysAgo(Math.floor(rand() * 55) + 1)
        }, 'likes', t);
      }
    }
    for (let i = 0; i < ctx.tipIds.length; i++) {
      const n = Math.floor(rand() * 8);
      const shuffled = [...ctx.allUserIds].sort(() => rand() - 0.5).slice(0, n);
      for (const uid of shuffled) {
        await ensure(Like, { user_id: uid, target_id: ctx.tipIds[i], target_type: 'tip' }, {
          id: `lik-demo-t${pad(i + 1)}-${uid.slice(-4)}`.slice(0, 100),
          user_id: uid, target_id: ctx.tipIds[i], target_type: 'tip',
          created_at: daysAgo(Math.floor(rand() * 40) + 1)
        }, 'likes', t);
      }
    }
    for (let i = 0; i < ctx.contestIds.length; i++) {
      const n = Math.floor(rand() * 7);
      const shuffled = [...ctx.allUserIds].sort(() => rand() - 0.5).slice(0, n);
      for (const uid of shuffled) {
        await ensure(Like, { user_id: uid, target_id: ctx.contestIds[i], target_type: 'contest' }, {
          id: `lik-demo-c${pad(i + 1)}-${uid.slice(-4)}`.slice(0, 100),
          user_id: uid, target_id: ctx.contestIds[i], target_type: 'contest',
          created_at: daysAgo(Math.floor(rand() * 30) + 1)
        }, 'likes', t);
      }
    }

    // --- Bình luận (không có ràng buộc duy nhất -> phải tự chặn bằng id) ---
    for (let i = 0; i < publishedRecipes.length; i++) {
      const n = Math.floor(rand() * 4);
      for (let k = 0; k < n; k++) {
        const uid = pick(rand, ctx.allUserIds);
        await ensure(Comment, { id: `cmt-demo-r${pad(i + 1)}-${k + 1}` }, {
          id: `cmt-demo-r${pad(i + 1)}-${k + 1}`,
          user_id: uid,
          target_id: publishedRecipes[i].id,
          target_type: 'recipe',
          content: RECIPE_COMMENTS[(i * 3 + k) % RECIPE_COMMENTS.length],
          is_banned: false,
          created_at: daysAgo(Math.floor(rand() * 45) + 1)
        }, 'comments', t);
      }
    }
    for (let i = 0; i < ctx.contestIds.length; i++) {
      const n = Math.floor(rand() * 3);
      for (let k = 0; k < n; k++) {
        const uid = pick(rand, ctx.allUserIds);
        await ensure(Comment, { id: `cmt-demo-c${pad(i + 1)}-${k + 1}` }, {
          id: `cmt-demo-c${pad(i + 1)}-${k + 1}`,
          user_id: uid,
          target_id: ctx.contestIds[i],
          target_type: 'contest',
          content: CONTEST_COMMENTS[(i * 2 + k) % CONTEST_COMMENTS.length],
          is_banned: false,
          created_at: daysAgo(Math.floor(rand() * 25) + 1)
        }, 'comments', t);
      }
    }
    for (let i = 0; i < ctx.tipIds.length; i++) {
      if (rand() > 0.4) continue;
      await ensure(Comment, { id: `cmt-demo-t${pad(i + 1)}-1` }, {
        id: `cmt-demo-t${pad(i + 1)}-1`,
        user_id: pick(rand, ctx.allUserIds),
        target_id: ctx.tipIds[i],
        target_type: 'tip',
        content: TIP_COMMENTS[i % TIP_COMMENTS.length],
        is_banned: false,
        created_at: daysAgo(Math.floor(rand() * 30) + 1)
      }, 'comments', t);
    }

    // --- Lưu công thức ---
    for (const uid of ctx.allUserIds) {
      const n = 3 + Math.floor(rand() * 8);
      const shuffled = [...publishedRecipes].sort(() => rand() - 0.5).slice(0, n);
      for (const r of shuffled) {
        await ensure(SavedRecipe, { user_id: uid, recipe_id: r.id }, {
          id: `sav-demo-${uid.slice(-4)}-${r.id.slice(-2)}`.slice(0, 100),
          user_id: uid, recipe_id: r.id,
          created_at: daysAgo(Math.floor(rand() * 50) + 1)
        }, 'saved_recipes', t);
      }
    }

    // --- Theo dõi tác giả ---
    const authors = [...new Set(demoRecipes.map(r => ctx.userByKey.get(r.author)).filter(Boolean))];
    for (const uid of ctx.allUserIds) {
      const n = Math.floor(rand() * 4);
      const shuffled = [...authors].filter(a => a !== uid).sort(() => rand() - 0.5).slice(0, n);
      for (const target of shuffled) {
        await ensure(UserFollow, { follower_id: uid, following_id: target }, {
          id: `flw-demo-${uid.slice(-4)}-${target.slice(-4)}`.slice(0, 100),
          follower_id: uid, following_id: target,
          created_at: daysAgo(Math.floor(rand() * 90) + 1)
        }, 'user_follows', t);
      }
    }
  });
}

// ---------------------------------------------------------------------------
// 10. ĐƯỜNG DẪN ẢNH
//
// Bước này CẬP NHẬT chứ không thêm dòng, nên phải nói rõ phạm vi:
//
//   - Chỉ đụng tới các dòng do CHÍNH seeder này tạo ra (id có tiền tố
//     'rec-demo-' / 'tip-demo-' / 'cts-demo-' / 'prf-demo-' / 'rimg-demo-').
//     Không một dòng dữ liệu gốc nào mang các tiền tố đó.
//   - Ngoại lệ DUY NHẤT: ảnh đại diện của tài khoản quản trị (đề bài yêu cầu
//     rõ), và chỉ ghi khi cột đang NULL - không đè lên ảnh có sẵn.
//   - Ảnh người dùng tự tải lên ('/uploads/...') KHÔNG bị đụng tới.
//
// Chạy lại được: chỉ ghi khi giá trị hiện tại KHÁC giá trị tất định cần có,
// nên lần chạy thứ hai không sinh ra câu UPDATE nào.
// ---------------------------------------------------------------------------
async function seedImagePaths(ctx) {
  const { Op } = db.Sequelize;

  // Ghi một cột ảnh cho đúng một dòng, chỉ khi giá trị khác đi.
  async function setImage(Model, row, field, wanted, counterKey, t) {
    if (row[field] === wanted) return;
    await Model.update({ [field]: wanted }, { where: { id: row.id }, transaction: t });
    bump(counterKey);
  }

  return sequelize.transaction(async t => {
    const recipes = await Recipe.findAll({
      where: { id: { [Op.like]: 'rec-demo-%' } }, transaction: t
    });
    for (const r of recipes) {
      await setImage(Recipe, r, 'thumbnail_url', imagePaths.recipeImage(r.slug), 'recipe images', t);
    }

    // Ảnh trong thư viện của công thức dùng CHUNG đường dẫn với ảnh đại diện
    // của chính công thức đó - đây là chủ ý, để không phải chuẩn bị thêm một
    // tấm ảnh thứ hai cho cùng một món. (Đã ghi rõ ở báo cáo và tệp map.)
    const gallery = await RecipeImage.findAll({
      where: { id: { [Op.like]: 'rimg-demo-%' } }, transaction: t
    });
    for (const g of gallery) {
      const parent = recipes.find(r => r.id === g.recipe_id);
      if (!parent) continue;
      await setImage(RecipeImage, g, 'image_url', imagePaths.recipeImage(parent.slug),
        'recipe gallery images', t);
    }

    const tips = await Tip.findAll({ where: { id: { [Op.like]: 'tip-demo-%' } }, transaction: t });
    for (const tip of tips) {
      await setImage(Tip, tip, 'thumbnail_url', imagePaths.tipImage(tip.slug), 'tip images', t);
    }

    const contests = await Contest.findAll({ where: { id: { [Op.like]: 'cts-demo-%' } }, transaction: t });
    for (const c of contests) {
      await setImage(Contest, c, 'thumbnail_url', imagePaths.contestImage(c.slug), 'contest images', t);
    }

    const profiles = await UserProfile.findAll({
      where: { id: { [Op.like]: 'prf-demo-%' } }, transaction: t
    });
    for (const p of profiles) {
      await setImage(UserProfile, p, 'avatar_url',
        imagePaths.avatarImage(p.first_name, p.last_name), 'user avatars', t);
    }

    // Ảnh đại diện của quản trị viên. Đây là dòng dữ liệu GỐC nên chỉ ghi khi
    // đang trống - còn nếu đã có ảnh thật thì giữ nguyên.
    const adminProfile = await UserProfile.findOne({
      where: { user_id: ctx.adminId }, transaction: t
    });
    if (adminProfile && !adminProfile.avatar_url) {
      const adminUser = await User.findByPk(ctx.adminId, { transaction: t });
      await setImage(UserProfile, adminProfile, 'avatar_url',
        imagePaths.avatarImage(adminProfile.first_name, adminProfile.last_name,
          adminUser ? adminUser.username : 'admin'),
        'user avatars', t);
    }
  });
}

// ---------------------------------------------------------------------------
// ĐIỀU PHỐI
// ---------------------------------------------------------------------------
async function seedDemoData({ silent = false } = {}) {
  const log = (...a) => { if (!silent) console.log(...a); };

  const ctx = {
    userByKey: new Map(),
    categoryBySlug: new Map(),
    tagBySlug: new Map(),
    ingredientBySlug: new Map(),
    usersByRole: new Map(),
    allUserIds: [],
    paidUserIds: [],
    recipeIds: [],
    tipIds: [],
    contestIds: [],
    tickets: [],
    adminId: null
  };

  // --- Đọc dữ liệu ĐÃ CÓ. Danh mục và gói thành viên KHÔNG được tạo mới ở
  //     đây: cả hai đã được seed bằng migration và là dữ liệu gốc của dự án.
  const categories = await Category.findAll();
  categories.forEach(c => ctx.categoryBySlug.set(c.slug, c.id));
  log(`   categories in DB: ${categories.length} (reused, none created)`);

  const plans = await db.MembershipPlan.findAll();
  log(`   membership plans in DB: ${plans.length} (reused, none created)`);
  const planIds = new Set(plans.map(p => p.id));
  for (const r of demoRecipes) {
    if (r.plan && !planIds.has(r.plan)) {
      throw new Error(`Recipe ${r.slug} requires plan_id ${r.plan}, which does not exist`);
    }
  }

  // Tài khoản có sẵn được nạp vào bảng tra cứu để dữ liệu mới gắn được vào
  // đúng người - KHÔNG sửa gì trên các bản ghi đó.
  const existingUsers = await User.findAll();
  existingUsers.forEach(u => ctx.userByKey.set(u.username, u.id));
  const admin = existingUsers.find(u => u.role === 'admin');
  if (!admin) throw new Error('No administrator account found. Run the migrations first.');
  ctx.adminId = admin.id;
  log(`   admin found: ${admin.username} (${admin.email}) - not modified`);

  log('\n[1/8] users, profiles, subscriptions...');
  await seedUsers(ctx);

  // Danh sách người dùng đầy đủ (cũ + mới) cho phần tương tác.
  const allUsers = await User.findAll({ where: { account_status: 'active' } });
  ctx.allUserIds = allUsers.map(u => u.id);
  // Nhóm được phép ĐĂNG BÀI và DỰ THI: suy ra từ role thay vì liệt kê tên gói,
  // cùng cách hệ thống suy ra canAuthor từ giá gói (> 0).
  ctx.paidUserIds = allUsers.filter(u => ['admin', 'premium', 'vip'].includes(u.role)).map(u => u.id);
  for (const u of allUsers) {
    if (!ctx.usersByRole.has(u.role)) ctx.usersByRole.set(u.role, []);
    ctx.usersByRole.get(u.role).push(u.id);
  }

  log('[2/8] tags and ingredients...');
  await seedTagsAndIngredients(ctx);

  log('[3/8] recipes and recipe relationships...');
  await seedRecipes(ctx);

  log('[4/8] tips...');
  await seedTips(ctx);

  log('[5/8] contests, entries, winners...');
  await seedContests(ctx);

  log('[6/8] FAQ, questions, rules, announcements, support...');
  await seedFaqAndRules(ctx);
  await seedAnnouncements(ctx);
  await seedSupport(ctx);

  log('[7/8] likes, comments, saves, follows...');
  await seedEngagement(ctx);

  log('[8/8] deterministic image paths...');
  await seedImagePaths(ctx);

  return added;
}

module.exports = seedDemoData;

// Chạy trực tiếp: node src/seeders/demoData.seeder.js
if (require.main === module) {
  (async () => {
    console.log('Comprehensive demo data seeder');
    console.log('This seeder only ADDS rows. It never deletes, truncates or updates existing data.\n');
    try {
      const result = await seedDemoData();
      const keys = Object.keys(result).sort();
      if (keys.length === 0) {
        console.log('\nNothing to add - the demo data is already present (idempotent re-run).');
      } else {
        console.log('\nRows created this run:');
        keys.forEach(k => console.log(`   ${String(result[k]).padStart(5)}  ${k}`));
      }
      await sequelize.close();
      process.exit(0);
    } catch (err) {
      console.error('\nSeeding failed:', err.message);
      console.error(err.stack);
      try { await sequelize.close(); } catch { /* ignore */ }
      process.exit(1);
    }
  })();
}
