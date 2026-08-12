'use strict';

const settingService = require('../services/setting.service');

/**
 * Bom res.locals.siteSettings tren MOI trang (Sprint 9 Part 4) - diem noi
 * DUY NHAT de header/footer/cac view khac doc branding tu Control Center
 * (General/Appearance/Brand) thay vi ghi cung chuoi "JamesThew" o nhieu file
 * .ejs. Doc qua settingService nen da duoc cache (Map trong bo nho) - khong
 * them mot truy van DB nao cho moi request sau lan dau.
 *
 * Loi doc setting KHONG duoc lam hong trang: rieng voi maintenance.middleware,
 * day KHONG phai mot cong chan - that bai thi view van render voi cac gia tri
 * mac dinh cung trong header.ejs/footer.ejs.
 */
module.exports = async function siteSettingsMiddleware(req, res, next) {
    try {
        const [general, appearance, brand] = await Promise.all([
            settingService.getGeneralSettings(),
            settingService.getAppearanceSettings(),
            settingService.getBrandSettings()
        ]);
        res.locals.siteSettings = { general, appearance, brand };
    } catch (error) {
        res.locals.siteSettings = null;
    }
    next();
};
