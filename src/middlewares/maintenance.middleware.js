'use strict';

const settingService = require('../services/setting.service');

/**
 * Cong bao tri toan site (Sprint 9 Part 2) - vi du dau tien chung minh
 * Admin Control Center dieu khien hanh vi that cua site, khong chi luu gia
 * tri. Doc DUY NHAT qua settingService.getMaintenanceSettings() - khong tu
 * doc bang settings.
 *
 * Dat SAU middleware gan res.locals.user (app.js) de biet nguoi goi co phai
 * admin hay khong khi allow_admin_access bat.
 */

// Duong dan luon phai mo, ke ca khi dang bao tri: nguoi dang xuat can dang
// nhap lai va vao /admin de tat maintenance.enabled - neu khong site se tu
// khoa admin ra ngoai vinh vien.
const ALWAYS_ALLOWED_PREFIXES = ['/admin', '/login', '/logout', '/api/v1/auth', '/health'];

module.exports = async function maintenanceMiddleware(req, res, next) {
    if (ALWAYS_ALLOWED_PREFIXES.some(prefix => req.path.startsWith(prefix))) return next();

    try {
        const maintenance = await settingService.getMaintenanceSettings();
        if (!maintenance.enabled) return next();

        const isAdmin = res.locals.user && res.locals.user.role === 'admin';
        if (maintenance.allowAdminAccess && isAdmin) return next();

        return res.status(503).render('error', {
            title: 'Under Maintenance - James Thew',
            message: maintenance.message || 'We are performing scheduled maintenance. Please check back shortly.'
        });
    } catch (error) {
        console.error('maintenance.middleware error:', error);
        return next();
    }
};
