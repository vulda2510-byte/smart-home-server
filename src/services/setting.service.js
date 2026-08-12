'use strict';

const crypto = require('crypto');
const settingRepository = require('../repositories/setting.repository');
const settingGroupRepository = require('../repositories/settingGroup.repository');
const settingCategoryRepository = require('../repositories/settingCategory.repository');
const settingHistoryRepository = require('../repositories/settingHistory.repository');
const cache = require('./setting.cache');
const { Setting } = require('../models');

/**
 * ==================================================================
 * SETTINGS SERVICE (Sprint 9 Part 1 - Admin Control Center foundation)
 * ==================================================================
 *
 * Nguon cau hinh DUY NHAT cho toan bo site. Type casting, validation va cache
 * deu tap trung o day - khong Service nao khac duoc tu doc bang `settings`
 * hay tu ep kieu/validate lai gia tri.
 *
 * Sprint 9 Part 1 KHONG migrate module nao sang doc tu day; day chi la nen
 * mong de Part 2 su dung dan.
 */

function httpError(message, status) {
    const err = new Error(message);
    err.status = status;
    return err;
}

// AES-256-GCM cho gia tri type=password. Dung rieng mot key thay vi tai su
// dung SESSION_SECRET/JWT_SECRET de doi khoa ma hoa khong lam vo phien dang
// nhap hay token hien co.
const ENCRYPTION_KEY = crypto.createHash('sha256')
    .update(process.env.SETTINGS_ENCRYPTION_KEY || process.env.SESSION_SECRET || 'dev-settings-key')
    .digest();

function encryptPassword(plain) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
    const encrypted = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

function decryptPassword(stored) {
    if (!stored) return stored;
    const raw = Buffer.from(stored, 'base64');
    const iv = raw.subarray(0, 12);
    const authTag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

// Ep KIEU LUU (chuoi trong DB) -> gia tri da doc cho tang goi dung.
// `fromEnvironment` = true khi rawValue lay tu process.env (Sprint 9 Part 2):
// gia tri do la PLAINTEXT that (vd JWT_SECRET), khong phai chuoi da ma hoa
// AES-GCM luu trong cot `value`, nen kieu password KHONG duoc giai ma lai.
function castValue(setting, rawValue, fromEnvironment = false) {
    if (rawValue === null || rawValue === undefined) return null;

    switch (setting.type) {
        case Setting.TYPES.BOOLEAN:
            return rawValue === 'true' || rawValue === true;
        case Setting.TYPES.INTEGER:
        case Setting.TYPES.DURATION:
            return parseInt(rawValue, 10);
        case Setting.TYPES.FLOAT:
        case Setting.TYPES.PERCENTAGE:
            return parseFloat(rawValue);
        case Setting.TYPES.JSON:
            return JSON.parse(rawValue);
        case Setting.TYPES.PASSWORD:
            return fromEnvironment ? String(rawValue) : decryptPassword(rawValue);
        default:
            return String(rawValue);
    }
}

// Ep gia tri NGUOI DUNG NHAP -> chuoi de luu xuong cot `value`. Cung la noi
// DUY NHAT validate type/range/regex/allowed_values/required.
function serializeAndValidate(setting, inputValue) {
    if (setting.is_required && (inputValue === null || inputValue === undefined || inputValue === '')) {
        throw httpError(`Setting "${setting.key}" is required`, 400);
    }
    if (inputValue === null || inputValue === undefined || inputValue === '') {
        return null;
    }

    let serialized;
    let numericForRange = null;

    switch (setting.type) {
        case Setting.TYPES.BOOLEAN: {
            const boolValue = inputValue === true || inputValue === 'true';
            serialized = boolValue ? 'true' : 'false';
            break;
        }
        case Setting.TYPES.INTEGER:
        case Setting.TYPES.DURATION: {
            const intValue = parseInt(inputValue, 10);
            if (Number.isNaN(intValue)) throw httpError(`Setting "${setting.key}" must be an integer`, 400);
            numericForRange = intValue;
            serialized = String(intValue);
            break;
        }
        case Setting.TYPES.FLOAT:
        case Setting.TYPES.PERCENTAGE: {
            const floatValue = parseFloat(inputValue);
            if (Number.isNaN(floatValue)) throw httpError(`Setting "${setting.key}" must be a number`, 400);
            numericForRange = floatValue;
            serialized = String(floatValue);
            break;
        }
        case Setting.TYPES.JSON: {
            const jsonString = typeof inputValue === 'string' ? inputValue : JSON.stringify(inputValue);
            try {
                JSON.parse(jsonString);
            } catch {
                throw httpError(`Setting "${setting.key}" must be valid JSON`, 400);
            }
            serialized = jsonString;
            break;
        }
        case Setting.TYPES.PASSWORD:
            serialized = encryptPassword(inputValue);
            break;
        default:
            serialized = String(inputValue);
            numericForRange = serialized.length;
    }

    if (numericForRange !== null) {
        if (setting.minimum_value !== null && numericForRange < Number(setting.minimum_value)) {
            throw httpError(`Setting "${setting.key}" must be >= ${setting.minimum_value}`, 400);
        }
        if (setting.maximum_value !== null && numericForRange > Number(setting.maximum_value)) {
            throw httpError(`Setting "${setting.key}" must be <= ${setting.maximum_value}`, 400);
        }
    }

    if (setting.allowed_values && Array.isArray(setting.allowed_values) && setting.allowed_values.length > 0) {
        if (!setting.allowed_values.includes(inputValue) && !setting.allowed_values.includes(serialized)) {
            throw httpError(`Setting "${setting.key}" must be one of: ${setting.allowed_values.join(', ')}`, 400);
        }
    }

    if (setting.validation_regex) {
        const pattern = new RegExp(setting.validation_regex);
        if (!pattern.test(serialized)) {
            throw httpError(`Setting "${setting.key}" does not match the required format`, 400);
        }
    }

    return serialized;
}

async function getSettingOrThrow(key) {
    const setting = await settingRepository.findByKey(key);
    if (!setting) throw httpError(`Setting "${key}" not found`, 404);
    return setting;
}

// "Bo trong" = admin khong nhap gi (khong phai muon xoa gia tri). Dung de
// phan biet "khong doi" voi chuoi rong that su.
function isBlank(value) {
    return value === null || value === undefined
        || (typeof value === 'string' && value.trim() === '');
}

// Gia tri THAT su duoc doc, uu tien bien moi truong neu setting bat
// allow_environment_override va bien do TON TAI (Sprint 9 Part 2). DB van
// giu gia tri fallback/mac dinh - production co the de secret ngoai DB.
// `fromEnvironment` bao castValue biet gia tri la PLAINTEXT (bien moi truong),
// khong phai chuoi da ma hoa nhu cot `value` cua kieu password.
function resolveRawValue(setting) {
    if (setting.allow_environment_override && setting.environment_key
        && process.env[setting.environment_key] !== undefined) {
        return { rawValue: process.env[setting.environment_key], fromEnvironment: true };
    }
    return { rawValue: setting.value ?? setting.default_value, fromEnvironment: false };
}

// Hinh dang AN TOAN de tra ve qua UI/API (Sprint 9 Part 2). Setting noi bo
// (is_internal) khong bao gio lo gia tri that ra ngoai - ham nay la noi
// DUY NHAT che gia tri, cac getter co kieu van tra gia tri that cho code
// noi bo (vd mailer doc security.jwt_secret) dung nhu binh thuong.
const MASKED_VALUE = '********';
function toPublicShape(setting) {
    const plain = typeof setting.toJSON === 'function' ? setting.toJSON() : { ...setting };
    if (plain.is_internal) {
        // Gia tri THAT co the nam o bien moi truong chu khong o cot `value`
        // (vd JWT_SECRET dat qua process.env) - van phai che, khong duoc de
        // lo qua viec hien thi "null"/rong khien admin tuong la chua co gia tri.
        const hasEnvValue = plain.allow_environment_override && plain.environment_key
            && process.env[plain.environment_key] !== undefined;
        if (plain.value || hasEnvValue) plain.value = MASKED_VALUE;
        if (plain.default_value) plain.default_value = MASKED_VALUE;
    }
    return plain;
}

module.exports = {
    TYPES: Setting.TYPES,
    SCOPES: Setting.SCOPES,

    async getCategories() {
        return settingCategoryRepository.findAllOrdered();
    },

    async getGroups(categoryId) {
        return settingGroupRepository.findByCategory(categoryId);
    },

    // Doc DONG Setting tho (chua ep kieu, chua che gia tri) - danh cho
    // controller can biet metadata (vd is_internal) truoc khi quyet dinh cach
    // tra ve. Day la diem noi DUY NHAT ra ngoai settingRepository - controller
    // khong duoc tu require settingRepository.
    async getSetting(key) {
        return settingRepository.findByKey(key);
    },

    async listSettings(filters = {}) {
        const page = Math.max(parseInt(filters.page, 10) || 1, 1);
        const limit = Math.min(Math.max(parseInt(filters.limit, 10) || 20, 1), 50);

        const { rows, count } = await settingRepository.search({
            category: filters.category,
            group: filters.group,
            search: filters.search,
            scope: filters.scope,
            page,
            limit
        });

        return { rows, count, page, limit, totalPages: Math.max(Math.ceil(count / limit), 1) };
    },

    // Hinh dang an toan (gia tri noi bo bi che) danh cho controller/API - xem
    // toPublicShape. Khong dung ham nay cho code doc gia tri de xu ly.
    toPublicShape,

    // Doc gia tri THO (da ep kieu, uu tien bien moi truong neu duoc bat) -
    // dung khi can biet setting co ton tai hay khong.
    async get(key) {
        if (cache.get(key) !== undefined) return cache.get(key);

        const setting = await settingRepository.findByKey(key);
        let value;
        if (setting) {
            const { rawValue, fromEnvironment } = resolveRawValue(setting);
            value = castValue(setting, rawValue, fromEnvironment);
        }
        cache.set(key, value);
        return value;
    },

    async getBoolean(key) { return Boolean(await this.get(key)); },
    async getInteger(key) { return Number(await this.get(key)); },
    async getFloat(key) { return Number(await this.get(key)); },
    async getString(key) { return String((await this.get(key)) ?? ''); },
    async getJSON(key) { return this.get(key); },
    async getEnum(key) { return this.get(key); },

    // Cho phep mot Setting kieu Boolean dong vai tro feature flag - khong tao
    // bang/mo hinh feature-flag rieng de tranh trung logic.
    async isFeatureEnabled(key) {
        return this.getBoolean(key);
    },

    async updateValue(key, rawInputValue, { userId, reason } = {}) {
        const setting = await getSettingOrThrow(key);

        // Setting noi bo (secret) khong bao gio lo gia tri that ra client, nen
        // client khong the biet gia tri hien tai de "giu nguyen neu khong doi"
        // - o day, BO TRONG nghia la "khong sua", khong phai "xoa gia tri".
        // Khong ghi DB, khong invalidate cache, khong tao lich su: khong co gi
        // thay doi. Neu khong chan o day, chuoi che "********" (hoac rong khi
        // client bo qua buoc dien san) se ghi de len secret that.
        if (setting.is_internal && isBlank(rawInputValue)) {
            return setting;
        }

        if (!setting.is_editable) {
            throw httpError(`Setting "${key}" is not editable`, 403);
        }

        const serializedValue = serializeAndValidate(setting, rawInputValue);
        const oldValue = setting.value;

        // Ghi gia tri moi va lich su trong CUNG mot transaction: neu ghi lich
        // su that bai, gia tri Setting khong duoc commit, nen cache khong bi
        // invalidate van dung DB thay vi giu mai gia tri cu trong khi DB da
        // doi (truoc day hai buoc ghi tach roi khien cache treo vinh vien).
        await Setting.sequelize.transaction(async (t) => {
            await setting.update({ value: serializedValue }, { transaction: t });
            await settingHistoryRepository.create({
                setting_id: setting.id,
                old_value: oldValue,
                new_value: serializedValue,
                changed_by: userId || null,
                reason: reason || null
            }, t);
        });

        cache.invalidate(key);
        return setting;
    },

    async restoreDefault(key, userId) {
        const setting = await getSettingOrThrow(key);
        return this.updateValue(key, castValue(setting, setting.default_value), {
            userId, reason: 'Restore default'
        });
    },

    async restoreGroup(groupId, userId) {
        const settings = await settingRepository.findByGroup(groupId);
        const results = [];
        for (const setting of settings) {
            results.push(await this.restoreDefault(setting.key, userId));
        }
        return results;
    },

    async restoreAll(userId) {
        const { rows } = await settingRepository.search({ page: 1, limit: 1000 });
        const results = [];
        for (const setting of rows) {
            results.push(await this.restoreDefault(setting.key, userId));
        }
        return results;
    },

    // ==================================================================
    // AGGREGATOR GETTERS (Sprint 9 Part 2)
    // ==================================================================
    // Moi module doc CHUM setting cua minh qua mot ham duy nhat thay vi goi
    // get()/getBoolean() le tung key (vd settingService.getGeneralSettings()
    // thay vi settingService.get('general.site_name')) - dung nhu vi du
    // settingService.getContestSettings() nguoi dung dua ra. Tra ve gia tri
    // THAT (khong che) vi day la duong doc noi bo, khong phai API cho UI.

    async getGeneralSettings() {
        return {
            siteName: await this.getString('general.site_name'),
            siteDescription: await this.getString('general.site_description'),
            companyName: await this.getString('general.company_name'),
            timezone: await this.getString('general.timezone'),
            dateFormat: await this.getString('general.date_format'),
            timeFormat: await this.getString('general.time_format'),
            defaultLanguage: await this.getString('general.default_language'),
            currency: await this.getString('general.currency'),
            region: await this.getString('general.region')
        };
    },

    async getAppearanceSettings() {
        return {
            logoUrl: await this.getString('appearance.logo_url'),
            faviconUrl: await this.getString('appearance.favicon_url'),
            homepageBannerUrl: await this.getString('appearance.homepage_banner_url'),
            theme: await this.getEnum('appearance.theme'),
            primaryColor: await this.getString('appearance.primary_color'),
            secondaryColor: await this.getString('appearance.secondary_color'),
            footerText: await this.getString('appearance.footer_text'),
            copyrightText: await this.getString('appearance.copyright_text'),
            socialLinks: await this.getJSON('appearance.social_links')
        };
    },

    async getLocalizationSettings() {
        return {
            defaultLocale: await this.getString('localization.default_locale'),
            availableLanguages: await this.getJSON('localization.available_languages'),
            dateLocale: await this.getString('localization.date_locale'),
            numberFormat: await this.getString('localization.number_format'),
            currencyFormat: await this.getString('localization.currency_format')
        };
    },

    async getBrandSettings() {
        return {
            supportEmail: await this.getString('brand.support_email'),
            supportPhone: await this.getString('brand.support_phone'),
            officeAddress: await this.getString('brand.office_address'),
            websiteUrl: await this.getString('brand.website_url'),
            privacyUrl: await this.getString('brand.privacy_url'),
            termsUrl: await this.getString('brand.terms_url')
        };
    },

    async getEmailSettings() {
        return {
            smtpHost: await this.getString('email.smtp_host'),
            smtpPort: await this.getInteger('email.smtp_port'),
            smtpUsername: await this.getString('email.smtp_username'),
            smtpPassword: await this.get('email.smtp_password'),
            senderName: await this.getString('email.sender_name'),
            senderAddress: await this.getString('email.sender_address'),
            replyEmail: await this.getString('email.reply_email'),
            timeout: await this.getInteger('email.timeout'),
            retryCount: await this.getInteger('email.retry_count'),
            queueSize: await this.getInteger('email.queue_size'),
            mockEmail: await this.isFeatureEnabled('developer.mock_email')
        };
    },

    async getSecuritySettings() {
        return {
            passwordMinLength: await this.getInteger('security.password_min_length'),
            sessionTimeout: await this.getInteger('security.session_timeout'),
            loginMaxAttempts: await this.getInteger('security.login_max_attempts'),
            rememberLoginEnabled: await this.getBoolean('security.remember_login_enabled'),
            captchaEnabled: await this.getBoolean('security.captcha_enabled'),
            twofaEnabled: await this.getBoolean('security.twofa_enabled'),
            allowedOrigins: await this.getJSON('security.allowed_origins'),
            apiRateLimit: await this.getInteger('security.api_rate_limit'),
            jwtExpiration: await this.getString('security.jwt_expiration'),
            jwtSecret: await this.get('security.jwt_secret'),
            bcryptRounds: await this.getInteger('security.bcrypt_rounds')
        };
    },

    async getDeveloperSettings() {
        return {
            debugMode: await this.getBoolean('developer.debug_mode'),
            apiLogging: await this.getBoolean('developer.api_logging'),
            sqlLogging: await this.getBoolean('developer.sql_logging'),
            mockPayment: await this.getBoolean('developer.mock_payment'),
            mockEmail: await this.getBoolean('developer.mock_email'),
            experimentalFeatures: await this.getJSON('developer.experimental_features')
        };
    },

    async getMaintenanceSettings() {
        return {
            enabled: await this.getBoolean('maintenance.enabled'),
            message: await this.getString('maintenance.message'),
            startAt: await this.getString('maintenance.start_at'),
            endAt: await this.getString('maintenance.end_at'),
            allowAdminAccess: await this.getBoolean('maintenance.allow_admin_access'),
            estimatedCompletion: await this.getString('maintenance.estimated_completion')
        };
    },

    // ==================================================================
    // AGGREGATOR GETTERS (Sprint 9 Part 3 - Membership, Recipes, Tips,
    // Contest, Hall of Fame)
    // ==================================================================

    async getMembershipSettings() {
        return {
            allowedBillingPeriods: await this.getJSON('membership.allowed_billing_periods'),
            defaultPageSize: await this.getInteger('membership.default_page_size')
        };
    },

    async getRecipeSettings() {
        return {
            defaultPageSize: await this.getInteger('recipes.default_page_size')
        };
    },

    async getTipSettings() {
        return {
            excerptLength: await this.getInteger('tips.excerpt_length'),
            latestWindowDays: await this.getInteger('tips.latest_window_days'),
            defaultPageSize: await this.getInteger('tips.default_page_size')
        };
    },

    async getContestSettings() {
        return {
            excerptLength: await this.getInteger('contest.excerpt_length'),
            defaultPageSize: await this.getInteger('contest.default_page_size'),
            entriesPageSize: await this.getInteger('contest.entries_page_size'),
            // Sprint Final Regression Part 1.1 - hạn mức hành động/ngày theo role,
            // trước đây ghi cứng trong contestAuth.middleware.js (dailyLimit.service
            // đọc trực tiếp key này, đặt ở đây để đồng bộ với các aggregator khác).
            dailyLimits: await this.getJSON('contest.daily_limits')
        };
    },

    async getHallOfFameSettings() {
        return {
            defaultPageSize: await this.getInteger('hall_of_fame.default_page_size')
        };
    },

    // ==================================================================
    // AGGREGATOR GETTERS (Sprint 9 Part 4 - Announcement, Support Center,
    // Feedback, Contact, FAQ, Rules)
    // ==================================================================

    async getAnnouncementSettings() {
        return {
            retentionDays: await this.getInteger('announcement.retention_days'),
            reminderAfterDays: await this.getInteger('announcement.reminder_after_days'),
            subscriptionWarningDays: await this.getInteger('announcement.subscription_warning_days'),
            sweepIntervalMinutes: await this.getInteger('announcement.sweep_interval_minutes'),
            creationLimits: await this.getJSON('announcement.creation_limits'),
            inboxExcerptLength: await this.getInteger('announcement.inbox_excerpt_length'),
            defaultPageSize: await this.getInteger('announcement.default_page_size')
        };
    },

    // Dung chung cho Feedback / Contact / FAQ Question - cua so rut lai va TTL
    // captcha von la MOT hang so bi lap ba lan truoc Part 4.
    async getSupportSettings() {
        return {
            withdrawWindowHours: await this.getInteger('support.withdraw_window_hours'),
            captchaTtlSeconds: await this.getInteger('support.captcha_ttl_seconds')
        };
    },

    async getFeedbackSettings() {
        return {
            guestMaxPerDay: await this.getInteger('feedback.guest_max_per_day'),
            memberMaxPerDay: await this.getInteger('feedback.member_max_per_day'),
            defaultPageSize: await this.getInteger('feedback.default_page_size')
        };
    },

    async getContactSettings() {
        return {
            guestMaxPerDay: await this.getInteger('contact.guest_max_per_day'),
            memberMaxPerDay: await this.getInteger('contact.member_max_per_day'),
            defaultPageSize: await this.getInteger('contact.default_page_size')
        };
    },

    // Gom ca cau hinh Question Queue (thay FaqSetting) lan cau hinh trang FAQ
    // cong khai - mot aggregator cho ca module FAQ.
    async getFaqSettings() {
        return {
            duplicateThreshold: await this.getInteger('faq.duplicate_threshold'),
            autoDraftEnabled: await this.getBoolean('faq.auto_draft_enabled'),
            autoDraftAnswer: await this.getString('faq.auto_draft_answer'),
            questionGuestMaxPerDay: await this.getInteger('faq.question_guest_max_per_day'),
            questionMemberMaxPerDay: await this.getInteger('faq.question_member_max_per_day'),
            // Trang FAQ CONG KHAI (faq.service.js getPublicIndex).
            defaultPageSize: await this.getInteger('faq.default_page_size'),
            // Question Queue quan tri + Profile "My Questions" - RIENG voi
            // defaultPageSize o tren (xem migration 20260810000002).
            questionDefaultPageSize: await this.getInteger('faq.question_default_page_size')
        };
    },

    async getRuleSettings() {
        return {
            defaultPageSize: await this.getInteger('rules.default_page_size')
        };
    },

    // Nen tang cho Sprint 9 Part 2 - chua co UI goi toi.
    async exportJSON() {
        const { rows } = await settingRepository.search({ page: 1, limit: 1000 });
        return rows.map(s => ({ key: s.key, value: s.value, type: s.type }));
    },

    async importJSON() {
        throw httpError('Import is not implemented yet (Sprint 9 Part 2)', 501);
    }
};
