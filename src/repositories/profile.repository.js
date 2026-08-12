// src/repositories/profile.repository.js
const { Op } = require('sequelize');
const BaseRepository = require('./base.repository');
const {
    User,
    UserProfile,
    Recipe,
    SavedRecipe,
    UserFollow,
    Like
} = require('../models');

class ProfileRepository extends BaseRepository {
    constructor() {
        super(User);
    }

    async findUserById(userId) {
        return User.findByPk(userId);
    }

    async findUserWithProfile(userId) {
        return User.findByPk(userId, {
            include: [{ model: UserProfile, as: 'profile', required: false }]
        });
    }

    async countRecipes(userId) {
        return Recipe.count({ where: { user_id: userId } });
    }

    async countFollowers(userId) {
        return UserFollow.count({ where: { following_id: userId } });
    }

    /**
     * Số công thức đã lưu mà THỰC SỰ còn hiển thị được.
     *
     * Trước đây hàm này đếm thẳng số dòng saved_recipes, trong khi danh sách
     * lại loại bỏ công thức đã bị xoá mềm -> thẻ "Saved" trên Dashboard báo một
     * con số mà tab Saved Recipes không bao giờ đạt tới. INNER JOIN sang recipes
     * (Recipe là bảng paranoid nên bản ghi đã xoá tự động rơi ra) khiến bộ đếm
     * và danh sách dùng chung một định nghĩa.
     */
    async countSaved(userId) {
        return SavedRecipe.count({
            where: { user_id: userId },
            include: [{ model: Recipe, as: 'recipe', required: true, attributes: [] }]
        });
    }

    async countLikesOnUserRecipes(userId) {
        const userRecipes = await Recipe.findAll({ where: { user_id: userId }, attributes: ['id'] });
        const recipeIds = userRecipes.map(r => r.id);
        if (recipeIds.length === 0) return 0;
        return Like.count({ where: { target_id: recipeIds, target_type: 'recipe' } });
    }

    // findMyRecipes / findSavedRecipes đã GỠ khỏi đây.
    //
    // Chúng là đường đọc thứ hai vào bảng recipes, song song với
    // recipe.repository, nên thẻ công thức ở Profile thiếu hẳn các cờ
    // (tierName / locked / canManage) mà thẻ ở trang công khai và trang quản
    // trị đều có. Nay Profile gọi recipeService.findMineForProfile /
    // findSavedForProfile - đúng cách My Tips và My Contests đang làm.

    async findFollowedChefs(userId) {
        const followedRecords = await UserFollow.findAll({
            where: { follower_id: userId },
            include: [{
                model: User,
                as: 'following',
                include: [{ model: UserProfile, as: 'profile', required: false }]
            }]
        });
        return followedRecords.map(fr => fr.following).filter(Boolean);
    }

    // Truy vấn subscription / membership_plans đã chuyển sang
    // repositories/membership.repository.js để chỉ có một nơi định nghĩa
    // thế nào là "subscription còn hiệu lực".

    async searchUsers(query, excludeUserId, limit = 10) {
        const term = `%${query}%`;
        return User.findAll({
            where: {
                id: { [Op.ne]: excludeUserId },
                [Op.or]: [
                    { username: { [Op.like]: term } },
                    { '$profile.first_name$': { [Op.like]: term } },
                    { '$profile.last_name$': { [Op.like]: term } }
                ]
            },
            include: [{ model: UserProfile, as: 'profile', required: false }],
            attributes: ['id', 'username', 'role'],
            limit,
            subQuery: false,
            order: [['username', 'ASC']]
        });
    }

    async upsertProfile(userId, fields) {
        const [profile] = await UserProfile.findOrCreate({
            where: { user_id: userId },
            defaults: { user_id: userId, ...fields }
        });
        return profile.update(fields);
    }

    async updateAvatar(userId, avatarUrl) {
        const [profile] = await UserProfile.findOrCreate({
            where: { user_id: userId },
            defaults: { user_id: userId, avatar_url: avatarUrl }
        });
        return profile.update({ avatar_url: avatarUrl });
    }

    async updateEmail(userId, email) {
        const user = await User.findByPk(userId);
        if (!user) return null;
        return user.update({ email });
    }

    async findUserByEmail(email) {
        return User.findOne({ where: { email } });
    }

    async isEmailTaken(email, excludeUserId) {
        const existing = await User.findOne({ where: { email } });
        return !!(existing && existing.id !== excludeUserId);
    }

    async isRecipeSaved(userId, recipeId) {
        const existing = await SavedRecipe.findOne({ where: { user_id: userId, recipe_id: recipeId } });
        return !!existing;
    }

    async saveRecipe(userId, recipeId) {
        const [record] = await SavedRecipe.findOrCreate({
            where: { user_id: userId, recipe_id: recipeId },
            defaults: { user_id: userId, recipe_id: recipeId }
        });
        return record;
    }

    async unsaveRecipe(userId, recipeId) {
        const deletedCount = await SavedRecipe.destroy({ where: { user_id: userId, recipe_id: recipeId } });
        return deletedCount > 0;
    }

    async unfollowUser(followerId, followingId) {
        const deletedCount = await UserFollow.destroy({ where: { follower_id: followerId, following_id: followingId } });
        return deletedCount > 0;
    }
}

module.exports = new ProfileRepository();
