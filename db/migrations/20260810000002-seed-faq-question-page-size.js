'use strict';

const crypto = require('crypto');

/**
 * Sprint 9 Part 4 follow-up - `faq.default_page_size` (them trong
 * 20260810000001) chi danh cho trang FAQ CONG KHAI (faq.service.js
 * getPublicIndex, mac dinh 10). Question Queue (faqQuestion.service.js
 * findAllForOwner/findAllForAdmin) truoc gio dung mac dinh RIENG cua repository
 * (20, xem faqQuestion.repository.js) - can mot key rieng de khong lam lech
 * page size cua trang quan tri/Profile "My Questions" xuong con 10.
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface) {
    const now = new Date();

    const [groupRows] = await queryInterface.sequelize.query(
      "SELECT id FROM setting_groups WHERE `key` = 'faq'"
    );
    const groupId = groupRows[0] && groupRows[0].id;
    if (!groupId) return;

    const [existing] = await queryInterface.sequelize.query(
      "SELECT `key` FROM settings WHERE `key` = 'faq.question_default_page_size'"
    );
    if (existing.length > 0) return;

    await queryInterface.bulkInsert('settings', [{
      id: crypto.randomUUID(),
      group_id: groupId,
      key: 'faq.question_default_page_size',
      label: 'Question Queue - Default Page Size',
      description: null,
      type: 'integer',
      value: '20',
      default_value: '20',
      minimum_value: '1',
      maximum_value: '100',
      allowed_values: null,
      validation_regex: null,
      placeholder: null,
      help_text: 'Page size for the admin Question Queue and the Profile "My Questions" list.',
      is_required: false,
      is_editable: true,
      is_visible: true,
      requires_restart: false,
      is_dangerous: false,
      is_experimental: false,
      display_order: 70,
      priority: 70,
      allow_environment_override: false,
      environment_key: null,
      is_internal: false,
      scope: 'faq',
      created_at: now,
      updated_at: now
    }]);
  },

  async down(queryInterface) {
    await queryInterface.bulkDelete('settings', { key: 'faq.question_default_page_size' });
  }
};
