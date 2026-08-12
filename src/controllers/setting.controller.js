'use strict';

const settingService = require('../services/setting.service');
const profileService = require('../services/profile.service');
const navigationService = require('../services/navigation.service');

/**
 * Admin Control Center (Sprint 9 Part 1).
 *
 * renderControlCenter dung chung layout Profile/Admin (dashboard-wrapper +
 * member-sidebar) giong moi trang admin khac - xem admin.controller.loadShell.
 * Cac ham con lai la API JSON cho bang tim kiem / phan trang / sua gia tri
 * o phia client (public/js/admin-control-center.js).
 */

function sendError(res, error, fallback = 'Internal server error') {
    const status = (error && error.status) || 500;
    if (status >= 500) {
        console.error('setting.controller error:', error);
    }
    return res.status(status).json({
        success: false,
        message: (error && error.message) || fallback
    });
}

module.exports = {
    // GET /admin/website-settings
    async renderControlCenter(req, res, next) {
        try {
            const data = await profileService.getDashboardData(res.locals.user.id);
            if (!data) {
                return res.redirect('/logout');
            }

            const categories = await settingService.getCategories();

            res.render('admin/control-center', {
                ...data,
                sidebarNav: navigationService.buildSidebar(data.user),
                title: 'Website Settings - James Thew',
                activeTab: 'admin-settings',
                categories,
                scopes: Object.values(settingService.SCOPES)
            });
        } catch (error) {
            console.error('setting.controller.renderControlCenter error:', error);
            next(error);
        }
    },

    // GET /api/v1/settings
    async list(req, res) {
        try {
            const result = await settingService.listSettings(req.query);
            return res.status(200).json({
                success: true,
                // toPublicShape che gia tri that cua setting is_internal (vd
                // JWT Secret, SMTP Password) - khong bao gio lo qua API.
                data: result.rows.map(settingService.toPublicShape),
                total: result.count,
                page: result.page,
                limit: result.limit,
                totalPages: result.totalPages
            });
        } catch (error) {
            return sendError(res, error);
        }
    },

    // GET /api/v1/settings/groups?category=xxx
    async listGroups(req, res) {
        try {
            const categories = await settingService.getCategories();
            const category = req.query.category
                ? categories.find(c => c.key === req.query.category)
                : null;
            const groups = category ? await settingService.getGroups(category.id) : [];
            return res.status(200).json({ success: true, data: groups });
        } catch (error) {
            return sendError(res, error);
        }
    },

    // GET /api/v1/settings/:key
    async getOne(req, res) {
        try {
            const setting = await settingService.getSetting(req.params.key);
            if (!setting) {
                return res.status(404).json({ success: false, message: `Setting "${req.params.key}" not found` });
            }
            // Setting noi bo tra ve gia tri da che, khong doc gia tri that qua
            // API danh cho UI (settingService.get van la duong doc noi bo).
            // Dung chung toPublicShape voi list()/update() - tranh viet lai
            // logic che gia tri o day.
            if (setting.is_internal) {
                return res.status(200).json({
                    success: true,
                    data: { key: req.params.key, value: settingService.toPublicShape(setting).value }
                });
            }
            const value = await settingService.get(req.params.key);
            return res.status(200).json({ success: true, data: { key: req.params.key, value } });
        } catch (error) {
            return sendError(res, error);
        }
    },

    // PATCH /api/v1/settings/:key
    async update(req, res) {
        try {
            const setting = await settingService.updateValue(req.params.key, req.body.value, {
                userId: res.locals.user.id,
                reason: req.body.reason
            });
            return res.status(200).json({ success: true, data: settingService.toPublicShape(setting) });
        } catch (error) {
            return sendError(res, error);
        }
    }
};
