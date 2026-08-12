'use strict';

const crypto = require('crypto');

/**
 * Sprint 9 Part 3 - setting that dau tien cho 5 module: Membership, Recipes,
 * Tips, Contest, Hall of Fame. Category/Group cua ca 5 da duoc seed tu Part 1
 * (20260806000005-seed-setting-categories-groups.js) - migration nay CHI chen
 * them Setting, khong tao Category/Group moi.
 *
 * Gia tri mac dinh lay dung tu hang so dang ghi cung trong code truoc khi
 * rewire (vd EXCERPT_LENGTH=180 o contest.service.js/tip.service.js, cac
 * pagination default limit trong tung *.repository.js...) de seed KHONG lam
 * lech hanh vi hien tai cua site.
 *
 * Contest va Contest Entries (contestSubmission.service.js) TRUOC Sprint 9
 * Part 3 moi noi tu giu mot hang so excerpt/preview =180 rieng - gop lai
 * thanh MOT setting `contest.excerpt_length` duy nhat (tranh trung gia tri).
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface) {
    const now = new Date();

    const [groupRows] = await queryInterface.sequelize.query(
      'SELECT id, `key` FROM setting_groups WHERE `key` IN (:keys)',
      { replacements: { keys: ['membership', 'recipes', 'tips', 'contest', 'hall_of_fame'] } }
    );
    const groupIdByKey = new Map(groupRows.map(r => [r.key, r.id]));

    const rows = [
      // ---------------- Membership (scope: membership) ----------------
      {
        group: 'membership', scope: 'membership', priority: 10, key: 'membership.allowed_billing_periods',
        label: 'Allowed Billing Periods', type: 'json',
        value: JSON.stringify([1, 5, 10]), default_value: JSON.stringify([1, 5, 10]),
        help_text: 'Number of billing periods a member may purchase at once (the 1x / 5x / 10x buttons on the Membership page). A sales rule, not plan data - plan pricing still comes from membership_plans.'
      },
      {
        group: 'membership', scope: 'membership', priority: 20, key: 'membership.default_page_size',
        label: 'Default Page Size', type: 'integer', value: '20', default_value: '20', minimum_value: '1', maximum_value: '100'
      },

      // ---------------- Recipes (scope: recipe) ----------------
      {
        group: 'recipes', scope: 'recipe', priority: 10, key: 'recipes.default_page_size',
        label: 'Default Page Size', type: 'integer', value: '6', default_value: '6', minimum_value: '1', maximum_value: '100'
      },

      // ---------------- Tips (scope: tip) ----------------
      {
        group: 'tips', scope: 'tip', priority: 10, key: 'tips.excerpt_length',
        label: 'Excerpt Length', type: 'integer', value: '180', default_value: '180', minimum_value: '20', maximum_value: '2000',
        help_text: 'Number of characters shown on a Tip card before truncating.'
      },
      {
        group: 'tips', scope: 'tip', priority: 20, key: 'tips.latest_window_days',
        label: 'Latest Window (Days)', type: 'integer', value: '14', default_value: '14', minimum_value: '1', maximum_value: '365',
        help_text: 'How many days a tip keeps the "New" badge after publishing.'
      },
      {
        group: 'tips', scope: 'tip', priority: 30, key: 'tips.default_page_size',
        label: 'Default Page Size', type: 'integer', value: '6', default_value: '6', minimum_value: '1', maximum_value: '100'
      },

      // ---------------- Contest (scope: contest) ----------------
      {
        group: 'contest', scope: 'contest', priority: 10, key: 'contest.excerpt_length',
        label: 'Excerpt Length', type: 'integer', value: '180', default_value: '180', minimum_value: '20', maximum_value: '2000',
        help_text: 'Shared preview/excerpt length for both Contest cards and Contest Entry cards.'
      },
      {
        group: 'contest', scope: 'contest', priority: 20, key: 'contest.default_page_size',
        label: 'Default Page Size', type: 'integer', value: '6', default_value: '6', minimum_value: '1', maximum_value: '100'
      },
      {
        group: 'contest', scope: 'contest', priority: 30, key: 'contest.entries_page_size',
        label: 'Entries Page Size', type: 'integer', value: '12', default_value: '12', minimum_value: '1', maximum_value: '100',
        help_text: 'Page size for the Contest Entries (submissions) list, separate from the Contest list itself.'
      },

      // ---------------- Hall of Fame (scope: contest) ----------------
      {
        group: 'hall_of_fame', scope: 'contest', priority: 10, key: 'hall_of_fame.default_page_size',
        label: 'Default Page Size', type: 'integer', value: '20', default_value: '20', minimum_value: '1', maximum_value: '100'
      }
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
        minimum_value: r.minimum_value ?? null,
        maximum_value: r.maximum_value ?? null,
        allowed_values: r.allowed_values ?? null,
        validation_regex: r.validation_regex ?? null,
        placeholder: r.placeholder ?? null,
        help_text: r.help_text || null,
        is_required: r.is_required ?? false,
        is_editable: r.is_editable ?? true,
        is_visible: r.is_visible ?? true,
        requires_restart: r.requires_restart ?? false,
        is_dangerous: r.is_dangerous ?? false,
        is_experimental: r.is_experimental ?? false,
        display_order: r.priority,
        priority: r.priority,
        allow_environment_override: false,
        environment_key: null,
        is_internal: false,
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
      'membership.allowed_billing_periods', 'membership.default_page_size',
      'recipes.default_page_size',
      'tips.excerpt_length', 'tips.latest_window_days', 'tips.default_page_size',
      'contest.excerpt_length', 'contest.default_page_size', 'contest.entries_page_size',
      'hall_of_fame.default_page_size'
    ];
    await queryInterface.bulkDelete('settings', { key: keys });
  }
};
