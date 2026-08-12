'use strict';

const crypto = require('crypto');

/**
 * Final Regression Part 1.1 - Contest Daily Limit architecture fix.
 *
 * Trước migration này, hạn mức hành động/ngày theo role (faq_ask/comment/
 * contest_create) được ghi cứng trong contestAuth.middleware.js. Migration
 * này chuyển đúng giá trị đó vào Control Center dưới dạng MỘT setting JSON
 * duy nhất `contest.daily_limits` - dailyLimit.service.js đọc key này thay
 * vì tự định nghĩa hằng số, tránh trùng constants.
 *
 * Nhóm 'contest' đã được seed từ Sprint 9 Part 3
 * (20260809000001-seed-part3-settings.js) - migration này chỉ chèn thêm
 * Setting, không tạo Category/Group mới.
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface) {
    const now = new Date();

    const [groupRows] = await queryInterface.sequelize.query(
      "SELECT id, `key` FROM setting_groups WHERE `key` = 'contest'"
    );
    const contestGroupId = groupRows[0] && groupRows[0].id;

    const key = 'contest.daily_limits';

    const [existingSettingRows] = await queryInterface.sequelize.query(
      'SELECT `key` FROM settings WHERE `key` = :key',
      { replacements: { key } }
    );

    if (existingSettingRows.length === 0 && contestGroupId) {
      await queryInterface.bulkInsert('settings', [{
        id: crypto.randomUUID(),
        group_id: contestGroupId,
        key,
        label: 'Daily Action Limits by Role',
        description: null,
        type: 'json',
        value: JSON.stringify({
          faq_ask: { free: 3, premium: 20, vip: 9999 },
          comment: { free: 5, premium: 50, vip: 9999 },
          contest_create: { free: 0, premium: 1, vip: 3 }
        }),
        default_value: JSON.stringify({
          faq_ask: { free: 3, premium: 20, vip: 9999 },
          comment: { free: 5, premium: 50, vip: 9999 },
          contest_create: { free: 0, premium: 1, vip: 3 }
        }),
        minimum_value: null,
        maximum_value: null,
        allowed_values: null,
        validation_regex: null,
        placeholder: null,
        help_text: 'Number of times per day a Free/Premium/VIP member may ask an FAQ question, post a contest comment, or create a contest. Admin is always exempt.',
        is_required: false,
        is_editable: true,
        is_visible: true,
        requires_restart: false,
        is_dangerous: false,
        is_experimental: false,
        display_order: 40,
        priority: 40,
        allow_environment_override: false,
        environment_key: null,
        is_internal: false,
        scope: 'contest',
        created_at: now,
        updated_at: now
      }]);
    }
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('settings', { key: 'contest.daily_limits' });
  }
};
