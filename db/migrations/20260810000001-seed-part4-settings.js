'use strict';

const crypto = require('crypto');

/**
 * Sprint 9 Part 4 - setting cho 6 module con lai: Announcement, Support
 * Center, Feedback, Contact, FAQ, Rules. Category/Group cua ca sau da duoc
 * seed tu Part 1 (20260806000005-seed-setting-categories-groups.js) - migration
 * nay CHI chen them Setting, khong tao Category/Group moi.
 *
 * Gia tri mac dinh lay dung tu hang so dang ghi cung trong code truoc khi
 * rewire (RETENTION_DAYS=30, GUEST_MAX_PER_DAY, WITHDRAW_WINDOW_HOURS=24...)
 * de seed KHONG lam lech hanh vi hien tai cua site.
 *
 * WITHDRAW_WINDOW_HOURS truoc Part 4 la BA hang so rieng =24 o ba model khac
 * nhau (Feedback, Contact, FaqQuestion) - gop lai thanh MOT setting
 * `support.withdraw_window_hours` duy nhat. Tuong tu, CAPTCHA_TTL_MS cua
 * antiSpam.service (dung chung Feedback/Contact/FAQ Question) gop thanh
 * `support.captcha_ttl_seconds`.
 *
 * `faq.duplicate_threshold` / `faq.auto_draft_enabled` / `faq.auto_draft_answer`
 * THAY THE bang `faq_settings` (singleton row) - gia tri seed lay dung tu dong
 * hien co trong bang do de khong mat tuy chinh cua admin (xem so sanh trong
 * up(), doc truc tiep tu faq_settings id=1 truoc khi chon gia tri seed).
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface) {
    const now = new Date();

    const [groupRows] = await queryInterface.sequelize.query(
      'SELECT id, `key` FROM setting_groups WHERE `key` IN (:keys)',
      { replacements: { keys: ['announcement', 'support_center', 'faq', 'rules'] } }
    );
    const groupIdByKey = new Map(groupRows.map(r => [r.key, r.id]));

    // Doc dong faq_settings hien co (neu co) de khong ghi de tuy chinh cua
    // admin bang gia tri mac dinh cung trong code.
    let faqSettingRow = null;
    try {
      const [rows] = await queryInterface.sequelize.query(
        'SELECT duplicate_threshold, auto_draft_enabled, auto_draft_answer FROM faq_settings WHERE id = 1'
      );
      faqSettingRow = rows[0] || null;
    } catch (_) {
      faqSettingRow = null;
    }

    const rows = [
      // ---------------- Announcement (scope: announcement) ----------------
      {
        group: 'announcement', scope: 'announcement', priority: 10, key: 'announcement.retention_days',
        label: 'Retention (Days)', type: 'integer', value: '30', default_value: '30', minimum_value: '1', maximum_value: '365',
        help_text: 'How long a published announcement stays in a recipient inbox before it is purged.'
      },
      {
        group: 'announcement', scope: 'announcement', priority: 20, key: 'announcement.reminder_after_days',
        label: 'Unread Reminder After (Days)', type: 'integer', value: '29', default_value: '29', minimum_value: '1', maximum_value: '365',
        help_text: 'Days after publishing before an unread announcement triggers a reminder (should stay just under Retention).'
      },
      {
        group: 'announcement', scope: 'announcement', priority: 30, key: 'announcement.subscription_warning_days',
        label: 'Subscription Expiry Warning (Days)', type: 'integer', value: '7', default_value: '7', minimum_value: '1', maximum_value: '60',
        help_text: 'How many days before a membership expires that a warning announcement is sent.'
      },
      {
        group: 'announcement', scope: 'announcement', priority: 40, key: 'announcement.sweep_interval_minutes',
        label: 'Retention Sweep Interval (Minutes)', type: 'integer', value: '10', default_value: '10', minimum_value: '1', maximum_value: '1440',
        help_text: 'Minimum minutes between retention/reminder sweeps (piggybacks on regular requests, no background job).'
      },
      {
        group: 'announcement', scope: 'announcement', priority: 50, key: 'announcement.creation_limits',
        label: 'Creation Limits by Tier', type: 'json',
        value: JSON.stringify({ paid: { daily: 10, weekly: 40, global: null }, top: { daily: 30, weekly: 100, global: { daily: 2, weekly: 5 } } }),
        default_value: JSON.stringify({ paid: { daily: 10, weekly: 40, global: null }, top: { daily: 30, weekly: 100, global: { daily: 2, weekly: 5 } } }),
        help_text: 'Daily/weekly announcement limits per plan tier ("paid" = cheapest paid plan, "top" = most expensive). Global-only limits nested under "global".'
      },
      {
        group: 'announcement', scope: 'announcement', priority: 60, key: 'announcement.inbox_excerpt_length',
        label: 'Inbox Excerpt Length', type: 'integer', value: '160', default_value: '160', minimum_value: '20', maximum_value: '1000',
        help_text: 'Number of characters shown for an announcement in the notification inbox before truncating.'
      },
      {
        group: 'announcement', scope: 'announcement', priority: 70, key: 'announcement.default_page_size',
        label: 'Default Page Size', type: 'integer', value: '20', default_value: '20', minimum_value: '1', maximum_value: '100'
      },

      // ---------------- Support Center (shared: Feedback/Contact/FAQ Q) ----------------
      {
        group: 'support_center', scope: 'support', priority: 10, key: 'support.withdraw_window_hours',
        label: 'Withdraw Window (Hours)', type: 'integer', value: '24', default_value: '24', minimum_value: '1', maximum_value: '168',
        help_text: 'How long a sender may withdraw their own Feedback / Contact request / FAQ question after submitting it.'
      },
      {
        group: 'support_center', scope: 'support', priority: 20, key: 'support.captcha_ttl_seconds',
        label: 'Guest Captcha TTL (Seconds)', type: 'integer', value: '600', default_value: '600', minimum_value: '30', maximum_value: '3600',
        help_text: 'How long a guest anti-spam arithmetic challenge stays valid, shared by Feedback, Contact and FAQ questions.'
      },
      {
        group: 'support_center', scope: 'support', priority: 30, key: 'feedback.guest_max_per_day',
        label: 'Feedback - Guest Daily Limit', type: 'integer', value: '5', default_value: '5', minimum_value: '1', maximum_value: '1000'
      },
      {
        group: 'support_center', scope: 'support', priority: 40, key: 'feedback.member_max_per_day',
        label: 'Feedback - Member Daily Limit', type: 'integer', value: '10', default_value: '10', minimum_value: '1', maximum_value: '1000'
      },
      {
        group: 'support_center', scope: 'support', priority: 50, key: 'feedback.default_page_size',
        label: 'Feedback - Default Page Size', type: 'integer', value: '20', default_value: '20', minimum_value: '1', maximum_value: '100'
      },
      {
        group: 'support_center', scope: 'support', priority: 60, key: 'contact.guest_max_per_day',
        label: 'Contact - Guest Daily Limit', type: 'integer', value: '3', default_value: '3', minimum_value: '1', maximum_value: '1000'
      },
      {
        group: 'support_center', scope: 'support', priority: 70, key: 'contact.member_max_per_day',
        label: 'Contact - Member Daily Limit', type: 'integer', value: '5', default_value: '5', minimum_value: '1', maximum_value: '1000'
      },
      {
        group: 'support_center', scope: 'support', priority: 80, key: 'contact.default_page_size',
        label: 'Contact - Default Page Size', type: 'integer', value: '20', default_value: '20', minimum_value: '1', maximum_value: '100'
      },

      // ---------------- FAQ (scope: faq) ----------------
      {
        group: 'faq', scope: 'faq', priority: 10, key: 'faq.duplicate_threshold',
        label: 'Question Duplicate Threshold', type: 'integer',
        value: String((faqSettingRow && faqSettingRow.duplicate_threshold) ?? 10),
        default_value: '10', minimum_value: '2', maximum_value: '1000',
        help_text: 'Times a question group must be asked before an automatic FAQ draft is created.'
      },
      {
        group: 'faq', scope: 'faq', priority: 20, key: 'faq.auto_draft_enabled',
        label: 'Auto-Draft Enabled', type: 'boolean',
        value: String((faqSettingRow ? !!faqSettingRow.auto_draft_enabled : true)),
        default_value: 'true'
      },
      {
        group: 'faq', scope: 'faq', priority: 30, key: 'faq.auto_draft_answer',
        label: 'Auto-Draft Answer Text', type: 'string',
        value: (faqSettingRow && faqSettingRow.auto_draft_answer)
          || 'This topic is currently under review by our support team.',
        default_value: 'This topic is currently under review by our support team.',
        help_text: 'Placeholder answer used for FAQ drafts created automatically from the Question Queue.'
      },
      {
        group: 'faq', scope: 'faq', priority: 40, key: 'faq.question_guest_max_per_day',
        label: 'Question Queue - Guest Daily Limit', type: 'integer', value: '5', default_value: '5', minimum_value: '1', maximum_value: '1000'
      },
      {
        group: 'faq', scope: 'faq', priority: 50, key: 'faq.question_member_max_per_day',
        label: 'Question Queue - Member Daily Limit', type: 'integer', value: '10', default_value: '10', minimum_value: '1', maximum_value: '1000'
      },
      {
        group: 'faq', scope: 'faq', priority: 60, key: 'faq.default_page_size',
        label: 'Public FAQ Page Size', type: 'integer', value: '10', default_value: '10', minimum_value: '1', maximum_value: '50'
      },

      // ---------------- Rules (scope: rules) ----------------
      {
        group: 'rules', scope: 'rules', priority: 10, key: 'rules.default_page_size',
        label: 'Admin Default Page Size', type: 'integer', value: '20', default_value: '20', minimum_value: '1', maximum_value: '100'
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
      'announcement.retention_days', 'announcement.reminder_after_days',
      'announcement.subscription_warning_days', 'announcement.sweep_interval_minutes',
      'announcement.creation_limits', 'announcement.inbox_excerpt_length', 'announcement.default_page_size',
      'support.withdraw_window_hours', 'support.captcha_ttl_seconds',
      'feedback.guest_max_per_day', 'feedback.member_max_per_day', 'feedback.default_page_size',
      'contact.guest_max_per_day', 'contact.member_max_per_day', 'contact.default_page_size',
      'faq.duplicate_threshold', 'faq.auto_draft_enabled', 'faq.auto_draft_answer',
      'faq.question_guest_max_per_day', 'faq.question_member_max_per_day', 'faq.default_page_size',
      'rules.default_page_size'
    ];
    await queryInterface.bulkDelete('settings', { key: keys });
  }
};
