'use strict';
const bcrypt = require('bcrypt');
const profileRepository = require('../repositories/profile.repository');
const membershipService = require('./membership.service');
const recipeService = require('./recipe.service');
const tipService = require('./tip.service');
const contestService = require('./contest.service');
const contestSubmissionService = require('./contestSubmission.service');
const settingService = require('./setting.service');

const DEFAULT_BCRYPT_ROUNDS = 10;
const DEFAULT_PASSWORD_MIN_LENGTH = 8;

class ProfileService {
    // Chuẩn hóa dữ liệu User + Profile thành 1 object phẳng cho view.
    // Không dùng fallback bịa dữ liệu (vd "Modern Gastronomy", "Hanoi, Vietnam") -
    // để trống thì view tự hiển thị "Not Specified".
    normalizeUser(currentUser) {
        const profile = currentUser.profile || {};
        return {
            id: currentUser.id,
            email: currentUser.email,
            username: currentUser.username || currentUser.email.split('@')[0],
            role: (currentUser.role || 'free').toLowerCase(),
            firstName: profile.first_name || '',
            lastName: profile.last_name || '',
            bio: profile.biography || '',
            cookingStyle: profile.cooking_style || '',
            location: profile.location || '',
            website: profile.website || '',
            phone: profile.phone || '',
            avatarUrl: profile.avatar_url || ''
        };
    }

    async getCurrentUser(userId) {
        const currentUser = await profileRepository.findUserWithProfile(userId);
        if (!currentUser) return null;
        return this.normalizeUser(currentUser);
    }

    async getStats(userId) {
        const [recipesCount, followersCount, likesCount, savedCount] = await Promise.all([
            profileRepository.countRecipes(userId),
            profileRepository.countFollowers(userId),
            profileRepository.countLikesOnUserRecipes(userId),
            profileRepository.countSaved(userId)
        ]);
        return { recipesCount, followersCount, likesCount, savedCount };
    }

    // Cấp thành viên được ủy quyền hoàn toàn cho membershipService.
    // Trang Membership, Profile, Sidebar và authorize() gọi chung một resolver
    // nên không bao giờ hiển thị lệch nhau.
    //
    // users.role KHÔNG còn là nguồn dữ liệu ở đây - nó chỉ được truyền vào để
    // resolver biết có cần đồng bộ lại cache phân quyền hay không.
    async resolveMembership(userId, role) {
        return membershipService.resolveMembership(userId, { currentRole: role });
    }

    async searchUsers(query, currentUserId) {
        const term = (query || '').trim();
        if (term.length < 2) return [];

        const users = await profileRepository.searchUsers(term, currentUserId);
        return users.map(u => {
            const profile = u.profile || {};
            const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim();
            return {
                id: u.id,
                username: u.username,
                fullName,
                role: (u.role || 'free').toLowerCase(),
                avatarUrl: profile.avatar_url || ''
            };
        });
    }

    async getDashboardData(userId) {
        const user = await this.getCurrentUser(userId);
        if (!user) return null;
        const [stats, membership] = await Promise.all([
            this.getStats(userId),
            this.resolveMembership(userId, user.role)
        ]);
        return { user, stats, membership };
    }

    /**
     * Profile > My Recipes & Saved Recipes.
     *
     * Danh sách do recipeService dựng (giống hệt cách trang My Tips gọi
     * tipService và My Contests gọi contestService) - profile KHÔNG truy vấn
     * thẳng bảng recipes nữa, nên thẻ ở Profile mang đúng những cờ mà thẻ ở
     * trang công khai và trang quản trị đang có.
     */
    async getRecipesData(userId, access) {
        const user = await this.getCurrentUser(userId);
        if (!user) return null;
        const [stats, membership, myRecipes, savedRecipes] = await Promise.all([
            this.getStats(userId),
            this.resolveMembership(userId, user.role),
            recipeService.findMineForProfile(userId, access),
            recipeService.findSavedForProfile(userId, access)
        ]);
        return {
            user,
            stats,
            membership,
            recipes: { my: myRecipes, saved: savedRecipes }
        };
    }

    // Profile > My Tips. Danh sách tip do tipService dựng (kể cả bản nháp của
    // chính người dùng) - profile không truy vấn thẳng bảng tips.
    async getTipsData(userId, access) {
        const user = await this.getCurrentUser(userId);
        if (!user) return null;
        const [stats, membership, tips] = await Promise.all([
            this.getStats(userId),
            this.resolveMembership(userId, user.role),
            tipService.findMineForProfile(userId, access)
        ]);
        return { user, stats, membership, tips };
    }

    // Profile > My Contest Entries. Danh sách do contestSubmissionService dựng
    // (kể cả bài đang chờ duyệt) - profile không truy vấn thẳng bảng.
    async getContestEntriesData(userId, access) {
        const user = await this.getCurrentUser(userId);
        if (!user) return null;
        const [stats, membership, entries] = await Promise.all([
            this.getStats(userId),
            this.resolveMembership(userId, user.role),
            contestSubmissionService.findMineForProfile(userId, access)
        ]);
        return { user, stats, membership, entries };
    }

    // ------------------------------------------------------------------
    // Contest Center (Sprint 3)
    //
    // profileService chỉ GHÉP dữ liệu: phần cuộc thi do contestService đếm,
    // phần bài dự thi do contestSubmissionService đếm. Không có truy vấn contest
    // nào được viết ở đây - mỗi module vẫn sở hữu dữ liệu của chính nó.
    // ------------------------------------------------------------------

    // Profile > Contest Center > Overview
    async getContestCenterData(userId, access) {
        const user = await this.getCurrentUser(userId);
        if (!user) return null;

        const [stats, membership, hosting, participating, wins] = await Promise.all([
            this.getStats(userId),
            this.resolveMembership(userId, user.role),
            contestService.getOwnerOverview(userId, access),
            contestSubmissionService.getMyEntryStats(userId, access),
            // Lịch sử đoạt giải (Sprint 5) - do contestService dựng, profile
            // KHÔNG truy vấn thẳng bảng contest_winners.
            contestService.getMyWinningHistory(userId)
        ]);

        return { user, stats, membership, hosting, participating, wins };
    }

    // Profile > Contest Center > My Contests
    async getMyContestsData(userId, access) {
        const user = await this.getCurrentUser(userId);
        if (!user) return null;

        const [stats, membership, contests] = await Promise.all([
            this.getStats(userId),
            this.resolveMembership(userId, user.role),
            contestService.findMineWithStats(userId, access)
        ]);

        return { user, stats, membership, contests };
    }

    /**
     * Profile > Contest Statistics (một cuộc thi).
     * Quyền sở hữu do contestService.getContestStatistics kiểm tra (ném 401/403/404),
     * profileService KHÔNG tự kiểm tra lại để tránh hai bộ quy tắc.
     */
    async getContestStatisticsData(userId, contestIdOrSlug, access) {
        const user = await this.getCurrentUser(userId);
        if (!user) return null;

        const [stats, membership, statistics] = await Promise.all([
            this.getStats(userId),
            this.resolveMembership(userId, user.role),
            contestService.getContestStatistics(contestIdOrSlug, access)
        ]);

        return { user, stats, membership, ...statistics };
    }

    async getSubscriptionData(userId) {
        const user = await this.getCurrentUser(userId);
        if (!user) return null;
        const [stats, membership] = await Promise.all([
            this.getStats(userId),
            this.resolveMembership(userId, user.role)
        ]);
        return { user, stats, membership };
    }

    async getSettingsData(userId) {
        const user = await this.getCurrentUser(userId);
        if (!user) return null;
        const [stats, membership] = await Promise.all([
            this.getStats(userId),
            this.resolveMembership(userId, user.role)
        ]);
        return { user, stats, membership };
    }

    async getFollowedChefs(userId) {
        return profileRepository.findFollowedChefs(userId);
    }

    async updateProfile(userId, fields) {
        const { firstName, lastName, bio, cookingStyle, location, website, phone } = fields;
        await profileRepository.upsertProfile(userId, {
            first_name: firstName ?? '',
            last_name: lastName ?? '',
            biography: bio ?? '',
            cooking_style: cookingStyle ?? '',
            location: location ?? '',
            website: website ?? '',
            phone: phone ?? ''
        });
        return { success: true };
    }

    async updateEmail(userId, email) {
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            const err = new Error('Please provide a valid email address.');
            err.status = 400;
            throw err;
        }
        const taken = await profileRepository.isEmailTaken(email, userId);
        if (taken) {
            const err = new Error('This email is already in use.');
            err.status = 409;
            throw err;
        }
        await profileRepository.updateEmail(userId, email);
        return { success: true };
    }

    async changePassword(userId, { currentPassword, newPassword, confirmNewPassword }) {
        if (!currentPassword) {
            const err = new Error('Current password is required.');
            err.status = 400;
            throw err;
        }
        const passwordMinLength = (await settingService.getInteger('security.password_min_length')) || DEFAULT_PASSWORD_MIN_LENGTH;
        if (!newPassword || newPassword.length < passwordMinLength) {
            const err = new Error(`New password must be at least ${passwordMinLength} characters long.`);
            err.status = 400;
            throw err;
        }
        if (newPassword !== confirmNewPassword) {
            const err = new Error('Password confirmation does not match.');
            err.status = 400;
            throw err;
        }

        const user = await profileRepository.findUserById(userId);
        if (!user) {
            const err = new Error('User not found.');
            err.status = 404;
            throw err;
        }

        const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
        if (!isMatch) {
            const err = new Error('Current password is incorrect.');
            err.status = 400;
            throw err;
        }

        const bcryptRounds = (await settingService.getInteger('security.bcrypt_rounds')) || DEFAULT_BCRYPT_ROUNDS;
        const hashedPassword = await bcrypt.hash(newPassword, bcryptRounds);
        await user.update({ password_hash: hashedPassword });
        return { success: true };
    }

    async updateAvatar(userId, avatarUrl) {
        await profileRepository.updateAvatar(userId, avatarUrl);
        return { success: true, avatarUrl };
    }

    async toggleSaveRecipe(userId, recipeId, action) {
        if (action === 'unsave') {
            await profileRepository.unsaveRecipe(userId, recipeId);
            return { success: true, saved: false };
        }
        await profileRepository.saveRecipe(userId, recipeId);
        return { success: true, saved: true };
    }

    async isRecipeSaved(userId, recipeId) {
        return profileRepository.isRecipeSaved(userId, recipeId);
    }

    async unfollowUser(followerId, followingId) {
        await profileRepository.unfollowUser(followerId, followingId);
        return { success: true };
    }
}

module.exports = new ProfileService();
