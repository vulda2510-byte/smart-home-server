'use strict';

const crypto = require('crypto');

/**
 * Sprint 9 Part 2 - noi dung setting THAT dau tien cho 8 category:
 * General, Appearance, Localization, Brand, Email, Security, Developer,
 * Maintenance. Localization/Brand/Maintenance chua co Category/Group (Part 1
 * moi chi seed cau truc) nen migration nay tao them 3 cap Category+Group
 * truoc khi chen Setting.
 *
 * Gia tri mac dinh lay tu audit cac hang so dang ghi cung trong code (vd
 * bcrypt rounds 10 o auth.service.js/profile.service.js, JWT expiresIn '1d'
 * o auth.controller.js, mau vang #C5A059 o base.css, SUPPORT_EMAIL o
 * mail.js...) de gia tri seed KHONG lech voi hanh vi hien tai cua site.
 *
 * `developer.maintenance_mode` (demo cua Part 1) duoc thay bang
 * `maintenance.enabled` that - xoa demo cu, khong giu hai setting trung vai
 * tro (tranh trung logic dung nhu yeu cau Part 2).
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface) {
    const now = new Date();

    // ---------- 1. Ba category moi (Localization, Brand, Maintenance) ----------
    const newCategories = [
      { key: 'localization', label: 'Localization', description: 'Locale, language and formatting defaults.', display_order: 19 },
      { key: 'brand', label: 'Brand', description: 'Public brand identity and contact information.', display_order: 20 },
      { key: 'maintenance', label: 'Maintenance', description: 'Maintenance mode and downtime messaging.', display_order: 21 }
    ];

    const [existingCategoryRows] = await queryInterface.sequelize.query(
      'SELECT id, `key` FROM setting_categories WHERE `key` IN (:keys)',
      { replacements: { keys: newCategories.map(c => c.key) } }
    );
    const existingCategoryKeys = new Set(existingCategoryRows.map(r => r.key));

    const categoriesToInsert = newCategories
      .filter(c => !existingCategoryKeys.has(c.key))
      .map(c => ({
        id: crypto.randomUUID(),
        key: c.key,
        label: c.label,
        description: c.description,
        icon: null,
        display_order: c.display_order,
        created_at: now,
        updated_at: now
      }));

    if (categoriesToInsert.length > 0) {
      await queryInterface.bulkInsert('setting_categories', categoriesToInsert);
    }

    // ---------- 2. Group 1:1 cho 3 category moi (giu nguyen pattern Part 1) ----------
    const [allNeededCategoryRows] = await queryInterface.sequelize.query(
      'SELECT id, `key` FROM setting_categories WHERE `key` IN (:keys)',
      { replacements: { keys: ['general', 'appearance', 'localization', 'brand', 'email', 'security', 'developer', 'maintenance'] } }
    );
    const categoryIdByKey = new Map(allNeededCategoryRows.map(r => [r.key, r.id]));

    const [existingGroupRows] = await queryInterface.sequelize.query(
      'SELECT category_id, `key` FROM setting_groups WHERE `key` IN (:keys)',
      { replacements: { keys: newCategories.map(c => c.key) } }
    );
    const existingGroupKeys = new Set(existingGroupRows.map(r => `${r.category_id}:${r.key}`));

    const groupsToInsert = newCategories
      .filter(c => !existingGroupKeys.has(`${categoryIdByKey.get(c.key)}:${c.key}`))
      .map(c => ({
        id: crypto.randomUUID(),
        category_id: categoryIdByKey.get(c.key),
        key: c.key,
        label: c.label,
        description: c.description,
        display_order: 1,
        created_at: now,
        updated_at: now
      }));

    if (groupsToInsert.length > 0) {
      await queryInterface.bulkInsert('setting_groups', groupsToInsert);
    }

    const [allGroupRows] = await queryInterface.sequelize.query(
      'SELECT id, `key`, category_id FROM setting_groups WHERE `key` IN (:keys)',
      { replacements: { keys: ['general', 'appearance', 'localization', 'brand', 'email', 'security', 'developer', 'maintenance'] } }
    );
    // Moi category hien chi co dung 1 group cung key (1:1) nen tra theo key la du.
    const groupIdByKey = new Map(allGroupRows.map(r => [r.key, r.id]));

    // ---------- 3. Xoa demo setting cua Part 1 - thay bang maintenance.enabled that ----------
    await queryInterface.bulkDelete('settings', { key: 'developer.maintenance_mode' });

    // ---------- 4. Setting that cho 8 category ----------
    const base = {
      minimum_value: null, maximum_value: null, allowed_values: null, validation_regex: null,
      placeholder: null, is_required: false, is_editable: true, is_visible: true,
      requires_restart: false, is_dangerous: false, is_experimental: false,
      allow_environment_override: false, environment_key: null, is_internal: false
    };

    const rows = [
      // ---------------- General (scope: global) ----------------
      { group: 'general', scope: 'global', priority: 10, key: 'general.site_name', label: 'Website Name', type: 'string', value: 'JamesThew', default_value: 'JamesThew', help_text: 'The public name of the website, shown in the header and page titles.' },
      { group: 'general', scope: 'global', priority: 20, key: 'general.site_description', label: 'Website Description', type: 'text', value: 'High-end culinary recipes, tips and cooking contests.', default_value: 'High-end culinary recipes, tips and cooking contests.' },
      { group: 'general', scope: 'global', priority: 30, key: 'general.company_name', label: 'Company Name', type: 'string', value: 'JamesThew Culinary Ltd.', default_value: 'JamesThew Culinary Ltd.' },
      { group: 'general', scope: 'global', priority: 40, key: 'general.timezone', label: 'Timezone', type: 'string', value: 'UTC', default_value: 'UTC', help_text: 'IANA timezone identifier, e.g. UTC, Asia/Ho_Chi_Minh.' },
      { group: 'general', scope: 'global', priority: 50, key: 'general.date_format', label: 'Date Format', type: 'string', value: 'DD/MM/YYYY', default_value: 'DD/MM/YYYY' },
      { group: 'general', scope: 'global', priority: 60, key: 'general.time_format', label: 'Time Format', type: 'enum', value: '24h', default_value: '24h', allowed_values: JSON.stringify(['12h', '24h']) },
      { group: 'general', scope: 'global', priority: 70, key: 'general.default_language', label: 'Default Language', type: 'string', value: 'en', default_value: 'en' },
      { group: 'general', scope: 'global', priority: 80, key: 'general.currency', label: 'Currency', type: 'string', value: 'USD', default_value: 'USD' },
      { group: 'general', scope: 'global', priority: 90, key: 'general.region', label: 'Region', type: 'string', value: 'US', default_value: 'US' },

      // ---------------- Appearance (scope: global) ----------------
      { group: 'appearance', scope: 'global', priority: 10, key: 'appearance.logo_url', label: 'Logo', type: 'url', value: null, default_value: null, placeholder: '/images/logo.png' },
      { group: 'appearance', scope: 'global', priority: 20, key: 'appearance.favicon_url', label: 'Favicon', type: 'url', value: null, default_value: null, placeholder: '/images/favicon.ico' },
      { group: 'appearance', scope: 'global', priority: 30, key: 'appearance.homepage_banner_url', label: 'Homepage Banner', type: 'url', value: '/images/membership-banner.png', default_value: '/images/membership-banner.png' },
      { group: 'appearance', scope: 'global', priority: 40, key: 'appearance.theme', label: 'Theme', type: 'enum', value: 'light', default_value: 'light', allowed_values: JSON.stringify(['light', 'dark', 'auto']) },
      { group: 'appearance', scope: 'global', priority: 50, key: 'appearance.primary_color', label: 'Primary Color', type: 'color', value: '#C5A059', default_value: '#C5A059' },
      { group: 'appearance', scope: 'global', priority: 60, key: 'appearance.secondary_color', label: 'Secondary Color', type: 'color', value: '#A88746', default_value: '#A88746' },
      { group: 'appearance', scope: 'global', priority: 70, key: 'appearance.footer_text', label: 'Footer', type: 'text', value: 'Fine dining recipes, tips and contests from Chef James Thew.', default_value: 'Fine dining recipes, tips and contests from Chef James Thew.' },
      { group: 'appearance', scope: 'global', priority: 80, key: 'appearance.copyright_text', label: 'Copyright', type: 'string', value: 'JamesThew. All rights reserved.', default_value: 'JamesThew. All rights reserved.' },
      { group: 'appearance', scope: 'global', priority: 90, key: 'appearance.social_links', label: 'Social Links', type: 'json', value: JSON.stringify({}), default_value: JSON.stringify({}) },

      // ---------------- Localization (scope: global) ----------------
      { group: 'localization', scope: 'global', priority: 10, key: 'localization.default_locale', label: 'Default Locale', type: 'string', value: 'en-US', default_value: 'en-US' },
      { group: 'localization', scope: 'global', priority: 20, key: 'localization.available_languages', label: 'Available Languages', type: 'json', value: JSON.stringify(['en-US']), default_value: JSON.stringify(['en-US']) },
      { group: 'localization', scope: 'global', priority: 30, key: 'localization.date_locale', label: 'Date Locale', type: 'string', value: 'en-GB', default_value: 'en-GB', help_text: 'Locale used by Intl/toLocaleDateString calls across the site.' },
      { group: 'localization', scope: 'global', priority: 40, key: 'localization.number_format', label: 'Number Format', type: 'string', value: 'en-US', default_value: 'en-US' },
      { group: 'localization', scope: 'global', priority: 50, key: 'localization.currency_format', label: 'Currency Format', type: 'string', value: 'USD', default_value: 'USD' },

      // ---------------- Brand (scope: global) ----------------
      { group: 'brand', scope: 'global', priority: 10, key: 'brand.support_email', label: 'Support Email', type: 'email', value: 'jtsupport@gmail.com', default_value: 'jtsupport@gmail.com' },
      { group: 'brand', scope: 'global', priority: 20, key: 'brand.support_phone', label: 'Support Phone', type: 'string', value: null, default_value: null, placeholder: '+1 555 000 0000' },
      { group: 'brand', scope: 'global', priority: 30, key: 'brand.office_address', label: 'Office Address', type: 'text', value: null, default_value: null },
      { group: 'brand', scope: 'global', priority: 40, key: 'brand.website_url', label: 'Website URL', type: 'url', value: null, default_value: null, placeholder: 'https://jamesthew.com' },
      { group: 'brand', scope: 'global', priority: 50, key: 'brand.privacy_url', label: 'Privacy URL', type: 'url', value: '/privacy', default_value: '/privacy' },
      { group: 'brand', scope: 'global', priority: 60, key: 'brand.terms_url', label: 'Terms URL', type: 'url', value: '/terms', default_value: '/terms' },

      // ---------------- Email (scope: global) ----------------
      { group: 'email', scope: 'global', priority: 10, key: 'email.smtp_host', label: 'SMTP Host', type: 'string', value: null, default_value: null, placeholder: 'smtp.mailgun.org' },
      { group: 'email', scope: 'global', priority: 20, key: 'email.smtp_port', label: 'SMTP Port', type: 'integer', value: '587', default_value: '587', minimum_value: '1', maximum_value: '65535' },
      { group: 'email', scope: 'global', priority: 30, key: 'email.smtp_username', label: 'SMTP Username', type: 'string', value: null, default_value: null },
      {
        group: 'email', scope: 'global', priority: 40, key: 'email.smtp_password', label: 'SMTP Password', type: 'password',
        value: null, default_value: null, is_internal: true, allow_environment_override: true, environment_key: 'SMTP_PASSWORD',
        help_text: 'Stored encrypted. Set the SMTP_PASSWORD environment variable in production to keep the real secret out of the database.'
      },
      { group: 'email', scope: 'global', priority: 50, key: 'email.sender_name', label: 'Sender Name', type: 'string', value: 'James Thew Support', default_value: 'James Thew Support' },
      { group: 'email', scope: 'global', priority: 60, key: 'email.sender_address', label: 'Sender Address', type: 'email', value: 'jtsupport@gmail.com', default_value: 'jtsupport@gmail.com' },
      { group: 'email', scope: 'global', priority: 70, key: 'email.reply_email', label: 'Reply Email', type: 'email', value: 'jtsupport@gmail.com', default_value: 'jtsupport@gmail.com' },
      { group: 'email', scope: 'global', priority: 80, key: 'email.timeout', label: 'Timeout', type: 'duration', value: '5000', default_value: '5000', minimum_value: '1000', help_text: 'Milliseconds before an outgoing email attempt times out.' },
      { group: 'email', scope: 'global', priority: 90, key: 'email.retry_count', label: 'Retry Count', type: 'integer', value: '2', default_value: '2', minimum_value: '0', maximum_value: '10' },
      { group: 'email', scope: 'global', priority: 100, key: 'email.queue_size', label: 'Queue Size', type: 'integer', value: '100', default_value: '100', minimum_value: '1' },

      // ---------------- Security (scope: security) ----------------
      { group: 'security', scope: 'security', priority: 10, key: 'security.password_min_length', label: 'Password Minimum Length', type: 'integer', value: '8', default_value: '8', minimum_value: '6', maximum_value: '128' },
      { group: 'security', scope: 'security', priority: 20, key: 'security.session_timeout', label: 'Session Timeout', type: 'duration', value: '86400', default_value: '86400', help_text: 'Seconds before a login token expires (currently mirrors the 1-day auth cookie).' },
      { group: 'security', scope: 'security', priority: 30, key: 'security.login_max_attempts', label: 'Login Attempts', type: 'integer', value: '5', default_value: '5', minimum_value: '1' },
      { group: 'security', scope: 'security', priority: 40, key: 'security.remember_login_enabled', label: 'Remember Login', type: 'boolean', value: 'true', default_value: 'true' },
      { group: 'security', scope: 'security', priority: 50, key: 'security.captcha_enabled', label: 'CAPTCHA', type: 'boolean', value: 'false', default_value: 'false', is_experimental: true },
      { group: 'security', scope: 'security', priority: 60, key: 'security.twofa_enabled', label: '2FA Switch', type: 'boolean', value: 'false', default_value: 'false', is_experimental: true },
      { group: 'security', scope: 'security', priority: 70, key: 'security.allowed_origins', label: 'Allowed Origins', type: 'json', value: JSON.stringify([]), default_value: JSON.stringify([]), help_text: 'CORS allow-list. Empty means no cross-origin API access is configured yet.' },
      { group: 'security', scope: 'security', priority: 80, key: 'security.api_rate_limit', label: 'API Rate Limit', type: 'integer', value: '100', default_value: '100', help_text: 'Requests per minute per client (not yet enforced - see Sprint 9 Part 3).' },
      { group: 'security', scope: 'security', priority: 90, key: 'security.jwt_expiration', label: 'JWT Expiration', type: 'string', value: '1d', default_value: '1d' },
      {
        group: 'security', scope: 'security', priority: 100, key: 'security.jwt_secret', label: 'JWT Secret', type: 'password',
        value: null, default_value: null, is_internal: true, is_dangerous: true, allow_environment_override: true, environment_key: 'JWT_SECRET',
        help_text: 'Stored encrypted. Set the JWT_SECRET environment variable in production to keep the real secret out of the database.'
      },
      { group: 'security', scope: 'security', priority: 110, key: 'security.bcrypt_rounds', label: 'Bcrypt Rounds', type: 'integer', value: '10', default_value: '10', minimum_value: '4', maximum_value: '15', requires_restart: false, is_dangerous: true },

      // ---------------- Developer (scope: global) ----------------
      { group: 'developer', scope: 'global', priority: 10, key: 'developer.debug_mode', label: 'Debug Mode', type: 'boolean', value: 'false', default_value: 'false' },
      { group: 'developer', scope: 'global', priority: 20, key: 'developer.api_logging', label: 'API Logging', type: 'boolean', value: 'false', default_value: 'false' },
      { group: 'developer', scope: 'global', priority: 30, key: 'developer.sql_logging', label: 'SQL Logging', type: 'boolean', value: 'false', default_value: 'false' },
      { group: 'developer', scope: 'global', priority: 40, key: 'developer.mock_payment', label: 'Mock Payment', type: 'boolean', value: 'false', default_value: 'false', is_dangerous: true },
      { group: 'developer', scope: 'global', priority: 50, key: 'developer.mock_email', label: 'Mock Email', type: 'boolean', value: 'true', default_value: 'true', help_text: 'Single source of truth for email mocking - matches the current mail.js stub which does not send real email yet.' },
      { group: 'developer', scope: 'global', priority: 60, key: 'developer.experimental_features', label: 'Experimental Features', type: 'json', value: JSON.stringify([]), default_value: JSON.stringify([]), is_experimental: true },

      // ---------------- Maintenance (scope: maintenance) ----------------
      { group: 'maintenance', scope: 'maintenance', priority: 10, key: 'maintenance.enabled', label: 'Maintenance Enabled', type: 'boolean', value: 'false', default_value: 'false', is_dangerous: true },
      { group: 'maintenance', scope: 'maintenance', priority: 20, key: 'maintenance.message', label: 'Maintenance Message', type: 'text', value: 'We are performing scheduled maintenance. Please check back shortly.', default_value: 'We are performing scheduled maintenance. Please check back shortly.' },
      { group: 'maintenance', scope: 'maintenance', priority: 30, key: 'maintenance.start_at', label: 'Maintenance Start', type: 'string', value: null, default_value: null },
      { group: 'maintenance', scope: 'maintenance', priority: 40, key: 'maintenance.end_at', label: 'Maintenance End', type: 'string', value: null, default_value: null },
      { group: 'maintenance', scope: 'maintenance', priority: 50, key: 'maintenance.allow_admin_access', label: 'Allow Admin Access', type: 'boolean', value: 'true', default_value: 'true' },
      { group: 'maintenance', scope: 'maintenance', priority: 60, key: 'maintenance.estimated_completion', label: 'Estimated Completion', type: 'string', value: null, default_value: null }
    ];

    const [existingSettingRows] = await queryInterface.sequelize.query(
      'SELECT `key` FROM settings WHERE `key` IN (:keys)',
      { replacements: { keys: rows.map(r => r.key) } }
    );
    const existingSettingKeys = new Set(existingSettingRows.map(r => r.key));

    const settingsToInsert = rows
      .filter(r => !existingSettingKeys.has(r.key))
      .map(r => ({
        id: crypto.randomUUID(),
        group_id: groupIdByKey.get(r.group),
        key: r.key,
        label: r.label,
        description: r.description || null,
        type: r.type,
        value: r.value ?? null,
        default_value: r.default_value ?? null,
        minimum_value: r.minimum_value ?? base.minimum_value,
        maximum_value: r.maximum_value ?? base.maximum_value,
        allowed_values: r.allowed_values ?? base.allowed_values,
        validation_regex: r.validation_regex ?? base.validation_regex,
        placeholder: r.placeholder ?? base.placeholder,
        help_text: r.help_text || null,
        is_required: r.is_required ?? base.is_required,
        is_editable: r.is_editable ?? base.is_editable,
        is_visible: r.is_visible ?? base.is_visible,
        requires_restart: r.requires_restart ?? base.requires_restart,
        is_dangerous: r.is_dangerous ?? base.is_dangerous,
        is_experimental: r.is_experimental ?? base.is_experimental,
        display_order: r.priority,
        priority: r.priority,
        allow_environment_override: r.allow_environment_override ?? base.allow_environment_override,
        environment_key: r.environment_key ?? base.environment_key,
        is_internal: r.is_internal ?? base.is_internal,
        scope: r.scope,
        created_at: now,
        updated_at: now
      }));

    if (settingsToInsert.length > 0) {
      await queryInterface.bulkInsert('settings', settingsToInsert);
    }
  },

  async down(queryInterface) {
    const keys = [
      'general.site_name', 'general.site_description', 'general.company_name', 'general.timezone',
      'general.date_format', 'general.time_format', 'general.default_language', 'general.currency', 'general.region',
      'appearance.logo_url', 'appearance.favicon_url', 'appearance.homepage_banner_url', 'appearance.theme',
      'appearance.primary_color', 'appearance.secondary_color', 'appearance.footer_text', 'appearance.copyright_text', 'appearance.social_links',
      'localization.default_locale', 'localization.available_languages', 'localization.date_locale',
      'localization.number_format', 'localization.currency_format',
      'brand.support_email', 'brand.support_phone', 'brand.office_address', 'brand.website_url', 'brand.privacy_url', 'brand.terms_url',
      'email.smtp_host', 'email.smtp_port', 'email.smtp_username', 'email.smtp_password', 'email.sender_name',
      'email.sender_address', 'email.reply_email', 'email.timeout', 'email.retry_count', 'email.queue_size',
      'security.password_min_length', 'security.session_timeout', 'security.login_max_attempts', 'security.remember_login_enabled',
      'security.captcha_enabled', 'security.twofa_enabled', 'security.allowed_origins', 'security.api_rate_limit',
      'security.jwt_expiration', 'security.jwt_secret', 'security.bcrypt_rounds',
      'developer.debug_mode', 'developer.api_logging', 'developer.sql_logging', 'developer.mock_payment',
      'developer.mock_email', 'developer.experimental_features',
      'maintenance.enabled', 'maintenance.message', 'maintenance.start_at', 'maintenance.end_at',
      'maintenance.allow_admin_access', 'maintenance.estimated_completion'
    ];
    await queryInterface.bulkDelete('settings', { key: keys });

    await queryInterface.bulkDelete('setting_groups', { key: ['localization', 'brand', 'maintenance'] });
    await queryInterface.bulkDelete('setting_categories', { key: ['localization', 'brand', 'maintenance'] });

    // Khoi phuc demo setting cua Part 1 de down() doi xung voi up().
    const [developerGroupRows] = await queryInterface.sequelize.query(
      "SELECT id FROM setting_groups WHERE `key` = 'developer'"
    );
    const developerGroupId = developerGroupRows[0] && developerGroupRows[0].id;
    if (developerGroupId) {
      await queryInterface.bulkInsert('settings', [{
        id: crypto.randomUUID(),
        group_id: developerGroupId,
        key: 'developer.maintenance_mode',
        label: 'Maintenance Mode',
        description: 'When enabled, marks the site as running in maintenance mode.',
        type: 'boolean',
        value: 'false',
        default_value: 'false',
        is_required: true,
        is_editable: true,
        is_visible: true,
        is_experimental: true,
        display_order: 1,
        priority: 1,
        scope: 'global',
        created_at: new Date(),
        updated_at: new Date()
      }]);
    }
  }
};
