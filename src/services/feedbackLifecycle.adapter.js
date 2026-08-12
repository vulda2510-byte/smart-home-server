'use strict';

const { SupportLifecycleAdapter } = require('./supportLifecycle.adapter');
const feedbackRepository = require('../repositories/feedback.repository');

/**
 * FEEDBACK LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.4).
 *
 * Không có quy tắc riêng ngoài những gì phiếu hỗ trợ nào cũng có, nên lớp này
 * chỉ khai báo danh tính module. Mọi hành vi - kể cả lệnh cấm xoá vĩnh viễn -
 * nằm ở SupportLifecycleAdapter, viết một lần cho cả ba module.
 */
module.exports = new SupportLifecycleAdapter('feedback', feedbackRepository, 'Feedback');
