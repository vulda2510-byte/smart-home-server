// src/controllers/profile.controller.js
const profileService = require('../services/profile.service');
const navigationService = require('../services/navigation.service');

module.exports = {
    // 1. Dashboard: profile overview stats + bio card + followed chefs
    async getDashboard(req, res, next) {
        try {
            const userId = res.locals.user.id;
            const data = await profileService.getDashboardData(userId);
            if (!data) return res.redirect('/logout');

            const followedChefs = await profileService.getFollowedChefs(userId);

            res.render('profile/dashboard', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                followedChefs,
                activeTab: 'dashboard'
            });
        } catch (error) {
            console.error('profile.controller.getDashboard error:', error);
            next(error);
        }
    },

    // 2. Recipes: My Recipes & Saved Recipes
    async getRecipes(req, res, next) {
        try {
            const userId = res.locals.user.id;
            // req.recipeAccess do attachRecipeAccess gắn ở tầng route - controller
            // không tự tính quyền (giống hệt My Tips và My Contests).
            const data = await profileService.getRecipesData(userId, req.recipeAccess);
            if (!data) return res.redirect('/logout');

            res.render('profile/recipes', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'recipes',
                access: req.recipeAccess
            });
        } catch (error) {
            console.error('profile.controller.getRecipes error:', error);
            next(error);
        }
    },

    // 3. Tips: My Tips (chỉ tip của chính người dùng, kể cả bản nháp)
    async getTips(req, res, next) {
        try {
            const userId = res.locals.user.id;
            // req.tipAccess do attachTipAccess gắn ở tầng route - controller
            // không tự tính quyền.
            const data = await profileService.getTipsData(userId, req.tipAccess);
            if (!data) return res.redirect('/logout');

            res.render('profile/tips', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'tips',
                access: req.tipAccess
            });
        } catch (error) {
            console.error('profile.controller.getTips error:', error);
            next(error);
        }
    },

    // 4. Contest Entries: bài dự thi của chính người dùng (mọi trạng thái)
    async getContestEntries(req, res, next) {
        try {
            const userId = res.locals.user.id;
            // req.contestAccess do attachContestAccess gắn ở tầng route.
            const data = await profileService.getContestEntriesData(userId, req.contestAccess);
            if (!data) return res.redirect('/logout');

            res.render('profile/contest-entries', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'contest-entries',
                access: req.contestAccess
            });
        } catch (error) {
            console.error('profile.controller.getContestEntries error:', error);
            next(error);
        }
    },

    // 4b. Contest Center > Overview - số liệu cuộc thi CỦA CHÍNH người dùng.
    async getContestCenter(req, res, next) {
        try {
            const userId = res.locals.user.id;
            const data = await profileService.getContestCenterData(userId, req.contestAccess);
            if (!data) return res.redirect('/logout');

            res.render('profile/contest-center', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'contest-center',
                access: req.contestAccess
            });
        } catch (error) {
            console.error('profile.controller.getContestCenter error:', error);
            next(error);
        }
    },

    // 4c. Contest Center > My Contests - cuộc thi do người dùng tổ chức.
    async getMyContests(req, res, next) {
        try {
            const userId = res.locals.user.id;
            const data = await profileService.getMyContestsData(userId, req.contestAccess);
            if (!data) return res.redirect('/logout');

            res.render('profile/contests', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'contest-mine',
                access: req.contestAccess
            });
        } catch (error) {
            console.error('profile.controller.getMyContests error:', error);
            next(error);
        }
    },

    /**
     * 4d. Contest Statistics của MỘT cuộc thi.
     * Quyền sở hữu do service kiểm tra; controller chỉ dịch mã lỗi sang trang.
     */
    async getContestStatistics(req, res, next) {
        try {
            const userId = res.locals.user.id;
            const data = await profileService.getContestStatisticsData(
                userId, req.params.id, req.contestAccess
            );
            if (!data) return res.redirect('/logout');

            res.render('profile/contest-statistics', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'contest-mine',
                access: req.contestAccess
            });
        } catch (error) {
            if (error.status === 404) {
                return res.status(404).render('error', {
                    title: 'Contest Not Found - James Thew',
                    message: 'Cuộc thi bạn muốn xem thống kê không tồn tại.'
                });
            }
            if (error.status === 403) {
                return res.status(403).render('error', {
                    title: 'Not Your Contest - James Thew',
                    message: error.message
                });
            }
            if (error.status === 401) return res.redirect('/login');
            console.error('profile.controller.getContestStatistics error:', error);
            next(error);
        }
    },

    // 5. Subscription details
    async getSubscription(req, res, next) {
        try {
            const userId = res.locals.user.id;
            const data = await profileService.getSubscriptionData(userId);
            if (!data) return res.redirect('/logout');

            res.render('profile/subscription', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'subscription'
            });
        } catch (error) {
            console.error('profile.controller.getSubscription error:', error);
            next(error);
        }
    },

    // 5. Account settings (profile info, email, password)
    async getSettings(req, res, next) {
        try {
            const userId = res.locals.user.id;
            const data = await profileService.getSettingsData(userId);
            if (!data) return res.redirect('/logout');

            res.render('profile/settings', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                activeTab: 'settings'
            });
        } catch (error) {
            console.error('profile.controller.getSettings error:', error);
            next(error);
        }
    }
};
