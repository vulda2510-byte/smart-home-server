'use strict';

const crypto = require('crypto');

/**
 * Seed CAU TRUC (Category + Group) cho Admin Control Center - KHONG seed toan
 * bo Setting cua tung module (theo dung yeu cau Sprint 9 Part 1: "chi xay
 * nen mong"). Moi Category hien co dung mot Group mac dinh cung key.
 *
 * Mot setting demo (`developer.maintenance_mode`) duoc them de chung minh
 * toan bo luong DB -> Model -> Repository -> Service -> Controller -> View
 * hoat dong, khong lien quan toi logic nghiep vu cua module nao.
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface) {
    const now = new Date();

    const categories = [
      { key: 'general', label: 'General', description: 'Site name, branding and global defaults.' },
      { key: 'membership', label: 'Membership', description: 'Plans, billing and subscription behaviour.' },
      { key: 'recipes', label: 'Recipes', description: 'Recipe publishing and display options.' },
      { key: 'tips', label: 'Tips', description: 'Cooking tips options.' },
      { key: 'contest', label: 'Contest', description: 'Contest rules and scheduling.' },
      { key: 'hall_of_fame', label: 'Hall Of Fame', description: 'Winner showcase options.' },
      { key: 'announcement', label: 'Announcement', description: 'Announcement limits and retention.' },
      { key: 'support_center', label: 'Support Center', description: 'Contact and support options.' },
      { key: 'faq', label: 'FAQ', description: 'Member question options.' },
      { key: 'rules', label: 'Rules', description: 'Site rules and policy pages.' },
      { key: 'email', label: 'Email', description: 'Outgoing email options.' },
      { key: 'security', label: 'Security', description: 'Authentication and access control.' },
      { key: 'automation', label: 'Automation', description: 'Scheduled jobs and sweeps.' },
      { key: 'moderation', label: 'Moderation', description: 'Content review options.' },
      { key: 'analytics', label: 'Analytics', description: 'Tracking and reporting options.' },
      { key: 'performance', label: 'Performance', description: 'Caching and pagination defaults.' },
      { key: 'appearance', label: 'Appearance', description: 'Theming and layout options.' },
      { key: 'developer', label: 'Developer', description: 'Feature flags and diagnostics.' }
    ];

    const [existingCategoryRows] = await queryInterface.sequelize.query(
      'SELECT id, `key` FROM setting_categories WHERE `key` IN (:keys)',
      { replacements: { keys: categories.map(c => c.key) } }
    );
    const existingCategoryKeys = new Set(existingCategoryRows.map(r => r.key));

    const categoriesToInsert = categories
      .filter(c => !existingCategoryKeys.has(c.key))
      .map((c, index) => ({
        id: crypto.randomUUID(),
        key: c.key,
        label: c.label,
        description: c.description,
        icon: null,
        display_order: index + 1,
        created_at: now,
        updated_at: now
      }));

    if (categoriesToInsert.length > 0) {
      await queryInterface.bulkInsert('setting_categories', categoriesToInsert);
    }

    const [categoryRows] = await queryInterface.sequelize.query(
      'SELECT id, `key` FROM setting_categories WHERE `key` IN (:keys)',
      { replacements: { keys: categories.map(c => c.key) } }
    );
    const categoryIdByKey = new Map(categoryRows.map(r => [r.key, r.id]));

    const [existingGroupRows] = await queryInterface.sequelize.query(
      'SELECT category_id, `key` FROM setting_groups WHERE `key` IN (:keys)',
      { replacements: { keys: categories.map(c => c.key) } }
    );
    const existingGroupKeys = new Set(existingGroupRows.map(r => `${r.category_id}:${r.key}`));

    const groupsToInsert = categories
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

    // Setting demo duoi Developer, chung minh luong doc/ghi hoat dong.
    // Luu y: group_id phai la id cua setting_groups (khong phai category id) -
    // moi category chi co dung 1 group cung key nen tra cuu lai theo key.
    const [developerGroupRows] = await queryInterface.sequelize.query(
      "SELECT id FROM setting_groups WHERE `key` = 'developer' AND category_id = :categoryId",
      { replacements: { categoryId: categoryIdByKey.get('developer') } }
    );
    const developerGroupId = developerGroupRows[0] && developerGroupRows[0].id;
    const [existingSettingRows] = await queryInterface.sequelize.query(
      "SELECT `key` FROM settings WHERE `key` = 'developer.maintenance_mode'"
    );

    if (developerGroupId && existingSettingRows.length === 0) {
      await queryInterface.bulkInsert('settings', [{
        id: crypto.randomUUID(),
        group_id: developerGroupId,
        key: 'developer.maintenance_mode',
        label: 'Maintenance Mode',
        description: 'When enabled, marks the site as running in maintenance mode.',
        type: 'boolean',
        value: 'false',
        default_value: 'false',
        minimum_value: null,
        maximum_value: null,
        allowed_values: null,
        validation_regex: null,
        placeholder: null,
        help_text: 'Demo setting proving the Control Center read/write pipeline end-to-end.',
        is_required: true,
        is_editable: true,
        is_visible: true,
        requires_restart: false,
        is_dangerous: false,
        is_experimental: true,
        display_order: 1,
        created_at: now,
        updated_at: now
      }]);
    }
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('settings', { key: 'developer.maintenance_mode' });
    await queryInterface.bulkDelete('setting_groups', {
      key: [
        'general', 'membership', 'recipes', 'tips', 'contest', 'hall_of_fame',
        'announcement', 'support_center', 'faq', 'rules', 'email', 'security',
        'automation', 'moderation', 'analytics', 'performance', 'appearance', 'developer'
      ]
    });
    await queryInterface.bulkDelete('setting_categories', {
      key: [
        'general', 'membership', 'recipes', 'tips', 'contest', 'hall_of_fame',
        'announcement', 'support_center', 'faq', 'rules', 'email', 'security',
        'automation', 'moderation', 'analytics', 'performance', 'appearance', 'developer'
      ]
    });
  }
};
