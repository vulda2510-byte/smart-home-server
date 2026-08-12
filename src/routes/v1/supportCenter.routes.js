// src/routes/v1/supportCenter.routes.js
// API JSON dùng CHUNG của Support Center (Sprint 7, Phần 4).
//
// Những gì riêng của từng module vẫn nằm ở feedback.routes.js và
// contact.routes.js. Ở đây chỉ có hai thứ bắc qua CẢ HAI:
//   - bảng số liệu hợp nhất
//   - tra cứu mã phiếu (một ô nhập, tự nhận FB- hay CT-)
const express = require('express');
const supportCenterController = require('../../controllers/supportCenter.controller');
const { attachSupportAccess } = require('../../middlewares/supportAccess.middleware');
const { query, validationResult } = require('express-validator');

const router = express.Router();

router.use(attachSupportAccess);

// Giống các validator khác của dự án: API trả JSON, không render trang lỗi.
function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();
  return res.status(400).json({ success: false, message: errors.array()[0].msg });
}

const summaryFilters = [
  query('search').optional().isString().isLength({ max: 120 }).trim(),
  query('dateFrom').optional({ values: 'falsy' })
    .isISO8601().withMessage('dateFrom must be a valid date (YYYY-MM-DD)'),
  query('dateTo').optional({ values: 'falsy' })
    .isISO8601().withMessage('dateTo must be a valid date (YYYY-MM-DD)')
];

const lookupTicket = [
  query('ticket')
    .notEmpty().withMessage('Enter a ticket number')
    .isString()
    .isLength({ max: 30 }).withMessage('That ticket number is too long')
    .trim()
];

// Quyền admin do service kiểm (assertIsAdmin bên trong getSummary của hai module).
router.get('/summary', summaryFilters, handleValidation, supportCenterController.getDashboard);

// KHÔNG có requireAuthApi: service tự phân quyền theo người gọi - admin tra được
// mọi phiếu, thành viên chỉ tra phiếu của mình, khách nhận 401.
router.get('/lookup', lookupTicket, handleValidation, supportCenterController.lookupTicket);

module.exports = router;
