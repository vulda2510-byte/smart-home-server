'use strict';

const { Sequelize, DataTypes } = require('sequelize');
const sequelize = require('../config/database');

// 1. Khởi tạo các Models
const User = require('./user')(sequelize, DataTypes);
const Recipe = require('./recipe')(sequelize, DataTypes);
const Category = require('./category')(sequelize, DataTypes);
const Ingredient = require('./ingredient')(sequelize, DataTypes);
const Tag = require('./tag')(sequelize, DataTypes);
const RecipeStep = require('./recipeStep')(sequelize, DataTypes);
const RecipeImage = require('./recipeImage')(sequelize, DataTypes);
const RecipeIngredient = require('./recipeIngredient')(sequelize, DataTypes);
const RecipeTag = require('./recipeTag')(sequelize, DataTypes);
const RecipeCategory = require('./recipe_categories')(sequelize, DataTypes);
const UserProfile = require('./userProfile')(sequelize, DataTypes);

// Cooking Tips (module nhúng trong trang Recipes)
const Tip = require('./tip')(sequelize, DataTypes);
const TipCategory = require('./tipCategory')(sequelize, DataTypes);

// Các model cho Contest & Tương tác
const Contest = require('./contest')(sequelize, DataTypes);
const ContestCategory = require('./contestCategory')(sequelize, DataTypes);
const ContestSubmission = require('./contestSubmission')(sequelize, DataTypes);
const ContestWinner = require('./contestWinner')(sequelize, DataTypes);
const Comment = require('./comment')(sequelize, DataTypes);
const Like = require('./like')(sequelize, DataTypes);
const FAQ = require('./faq')(sequelize, DataTypes);
const DailyLimit = require('./dailyLimit')(sequelize, DataTypes);
const Contact = require('./contact')(sequelize, DataTypes);
const SavedRecipe = require('./savedrecipe')(sequelize, DataTypes);
const UserFollow = require('./userfollow')(sequelize, DataTypes);
const MembershipPlan = require('./membershipplan')(sequelize, DataTypes);
const UserSubscription = require('./usersubscription')(sequelize, DataTypes);

// Announcement (Sprint 6). Nội dung và người nhận tách làm hai bảng để trạng
// thái đọc / xoá là của TỪNG người, không phải của thông báo.
const Announcement = require('./announcement')(sequelize, DataTypes);
const AnnouncementRecipient = require('./announcementRecipient')(sequelize, DataTypes);

// Feedback (Sprint 7, Phần 2) - Support Center. Khách và thành viên dùng chung
// một bảng; xem ghi chú đầu src/models/feedback.js.
const Feedback = require('./feedback')(sequelize, DataTypes);

// SupportEvent (Sprint 7, Phần 4) - lịch sử DÙNG CHUNG của Feedback và Contact:
// timeline, lịch sử trả lời và lịch sử thông báo nằm trong đúng một bảng.
const SupportEvent = require('./supportEvent')(sequelize, DataTypes);

// Rule (Sprint 8, Phần 1) - quy định DÙNG CHUNG của cả website. Một model cho
// cả ba nhóm Website / Recipe / Contest, phân biệt bằng cột `type`.
const Rule = require('./rule')(sequelize, DataTypes);

// FAQ Center (Sprint 8, Phần 2). Bốn bảng của CÙNG MỘT module:
//   FAQ             mục hỏi-đáp đã biên tập (công khai)
//   FaqQuestion     Question Queue - câu hỏi người dùng gửi, chưa xuất bản
//   FaqHelpfulVote  chi tiết phiếu Helpful, chỉ để chặn bầu trùng
//   FaqSetting      ngưỡng gộp trùng + hành vi tạo FAQ nháp tự động
const FaqQuestion = require('./faqQuestion')(sequelize, DataTypes);
const FaqHelpfulVote = require('./faqHelpfulVote')(sequelize, DataTypes);
const FaqSetting = require('./faqSetting')(sequelize, DataTypes);

// LifecycleEvent (Epic 1, Sprint B Phần 2) - nhật ký vòng đời DÙNG CHUNG của
// mọi module. Đây là bảng dùng chung DUY NHẤT của Lifecycle Platform: trạng
// thái nằm trong bảng của từng thực thể, chỉ lịch sử là gom về một chỗ.
const LifecycleEvent = require('./lifecycleEvent')(sequelize, DataTypes);

// Admin Control Center foundation (Sprint 9 Part 1).
const SettingCategory = require('./settingCategory')(sequelize, DataTypes);
const SettingGroup = require('./settingGroup')(sequelize, DataTypes);
const Setting = require('./setting')(sequelize, DataTypes);
const SettingHistory = require('./settingHistory')(sequelize, DataTypes);

// Membership Plans Management (Sprint 10 Part 3) - phần SẢN PHẨM của gói:
//   MembershipPlanBenefit  quyền lợi hiển thị trên thẻ gói
//   MembershipFeature      danh mục tính năng (nội dung của Feature Matrix)
//   MembershipPlanFeature  giá trị tính năng của từng gói - một ô của ma trận
//   MembershipPlanHistory  lịch sử sửa gói, cùng khuôn với SettingHistory
const MembershipPlanBenefit = require('./membershipPlanBenefit')(sequelize, DataTypes);
const MembershipFeature = require('./membershipFeature')(sequelize, DataTypes);
const MembershipPlanFeature = require('./membershipPlanFeature')(sequelize, DataTypes);
const MembershipPlanHistory = require('./membershipPlanHistory')(sequelize, DataTypes);

const db = {
  sequelize,
  Sequelize,
  User,
  Recipe,
  Category,
  Ingredient,
  Tag,
  RecipeStep,
  RecipeImage,
  RecipeIngredient,
  RecipeTag,
  RecipeCategory,
  Tip,
  TipCategory,
  Contest,
  ContestCategory,
  ContestSubmission,
  ContestWinner,
  Comment,
  Like,
  FAQ,
  UserProfile,
  DailyLimit,
  Contact,
  SavedRecipe,
  UserFollow,
  MembershipPlan,
  UserSubscription,
  Announcement,
  AnnouncementRecipient,
  Feedback,
  SupportEvent,
  Rule,
  FaqQuestion,
  FaqHelpfulVote,
  FaqSetting,
  LifecycleEvent,
  SettingCategory,
  SettingGroup,
  Setting,
  SettingHistory,
  MembershipPlanBenefit,
  MembershipFeature,
  MembershipPlanFeature,
  MembershipPlanHistory
};

// 2. Tự động gọi hàm associate() bên trong từng model (Nếu có)
Object.values(db).forEach((model) => {
  if (model && typeof model.associate === 'function') {
    model.associate(db);
  }
});

module.exports = db;