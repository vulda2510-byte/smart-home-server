'use strict';

const { SupportLifecycleAdapter } = require('./supportLifecycle.adapter');
const contactRepository = require('../repositories/contact.repository');

/**
 * CONTACT LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.4).
 *
 * Cùng hình dạng vòng đời với Feedback - hai module vốn đã là bản sao đối xứng
 * của nhau từ Sprint 7 Phần 3 ("full parity"). Không có quy tắc riêng nào.
 */
module.exports = new SupportLifecycleAdapter('contact', contactRepository, 'Contact request');
