'use strict';
const faqService = require('../services/faq.service');
const faqQuestionService = require('../services/faqQuestion.service');
const navigationService = require('../services/navigation.service');
const profileService = require('../services/profile.service');
const aboutService = require('../services/about.service');

/**
 * KHÔNG import Model ở tầng này và KHÔNG có một dòng quy tắc nghiệp vụ nào.
 *
 * Controller chỉ: nhận request -> gọi service -> dịch kết quả sang HTTP. Ngưỡng
 * gộp trùng, ai được xuất bản, khi nào sinh FAQ nháp - tất cả nằm ở tầng service.
 *
 * MỘT controller cho cả FAQ công khai lẫn Question Queue: chúng là hai mặt của
 * CÙNG một module (câu hỏi là đầu vào của FAQ), nên tách đôi sẽ khiến hai nửa
 * trông như hai tính năng rời nhau - đúng thứ đề bài cấm.
 */

/**
 * Thân request, luôn là một object.
 * Express 5 KHÔNG tự đặt req.body = {} nữa: một PATCH không kèm Content-Type sẽ
 * để req.body là undefined và `req.body.status` ném TypeError -> 500 thay cho
 * 400 đúng.
 */
const bodyOf = req => req.body || {};

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('faq.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback
  });
}

/**
 * Ngữ cảnh kỹ thuật của request.
 *
 * Đọc req ở ĐÂY chứ không truyền cả req xuống service - service phải dùng được
 * mà không cần biết Express tồn tại.
 */
function contextOf(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const ipAddress = (forwarded ? String(forwarded).split(',')[0] : '').trim()
    || req.ip
    || (req.socket && req.socket.remoteAddress)
    || null;

  return {
    ipAddress,
    userAgent: req.headers['user-agent'] || null
  };
}

class FaqController {
  // ==================================================================
  // A. TRANG CÔNG KHAI (EJS)
  // ==================================================================

  /**
   * GET /faq - Help Center công khai.
   * Khách chưa đăng nhập vẫn đọc được: người dùng phải tìm được câu trả lời
   * TRƯỚC khi cần tới Support Center.
   */
  async renderIndex(req, res, next) {
    try {
      const page = await faqService.getPublicIndex(req.query);
      const access = req.faqAccess || null;
      const signedIn = !!(access && access.userId);

      res.render('faq/index', {
        title: 'Frequently Asked Questions - James Thew',
        page,
        signedIn,
        supportEmail: aboutService.getSupportEmail(),
        // Thành viên không bị hỏi lại thông tin liên hệ khi đặt câu hỏi.
        contact: signedIn
          ? { name: res.locals.user.username, email: res.locals.user.email }
          : null,
        categories: faqService.categories,
        withdrawWindowHours: faqQuestionService.withdrawWindowHours
      });
    } catch (error) {
      console.error('faq.controller.renderIndex error:', error);
      next(error);
    }
  }

  /**
   * GET /faq/:id - một mục FAQ.
   *
   * `countView` bật ở ĐÂY và chỉ ở đây: API nội bộ không tăng lượt xem, nếu
   * không mỗi lần khu quản trị xem trước sẽ tự bơm số cho chính mục đó.
   */
  async renderDetail(req, res, next) {
    try {
      const data = await faqService.getPublicDetail(req.params.id, { countView: true });
      const viewerVote = await faqService.getViewerVote(req.params.id, {
        access: req.faqAccess,
        ipAddress: contextOf(req).ipAddress
      });

      res.render('faq/detail', {
        title: `${data.faq.title} - James Thew`,
        faq: data.faq,
        related: data.related,
        relatedRules: data.relatedRules,
        viewerVote,
        supportEmail: aboutService.getSupportEmail()
      });
    } catch (error) {
      if (error && error.status === 404) return next();
      console.error('faq.controller.renderDetail error:', error);
      next(error);
    }
  }

  /** GET /profile/questions - câu hỏi của CHÍNH người dùng. */
  async renderProfilePage(req, res, next) {
    try {
      const data = await profileService.getDashboardData(res.locals.user.id);
      if (!data) return res.redirect('/logout');

      res.render('profile/questions', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'questions',
        title: 'My Questions - James Thew',
        categories: faqService.categories,
        statusOptions: faqQuestionService.statusOptions,
        statusLabels: faqQuestionService.statusLabels,
        withdrawWindowHours: faqQuestionService.withdrawWindowHours
      });
    } catch (error) {
      console.error('faq.controller.renderProfilePage error:', error);
      next(error);
    }
  }

  /** GET /admin/faq - trang quản lý DUY NHẤT: FAQ + Question Queue + thống kê. */
  async renderAdminPage(req, res, next) {
    try {
      const data = await profileService.getDashboardData(res.locals.user.id);
      if (!data) return res.redirect('/logout');

      res.render('admin/faq', {
        ...data,
        sidebarNav: navigationService.buildSidebar(data.user),
        activeTab: 'admin-faq',
        title: 'FAQ Management - James Thew',
        categories: faqService.categories,
        faqStatusOptions: faqService.statusOptions,
        faqStatusLabels: faqService.statusLabels,
        questionStatusOptions: faqQuestionService.statusOptions,
        questionStatusLabels: faqQuestionService.statusLabels,
        ruleTypes: faqService.ruleTypes,
        faqSortOptions: faqService.sortOptions,
        questionSortOptions: faqQuestionService.sortOptions
      });
    } catch (error) {
      console.error('faq.controller.renderAdminPage error:', error);
      next(error);
    }
  }

  // ==================================================================
  // B. API CÔNG KHAI - FAQ
  // ==================================================================

  /** GET /api/v1/faq */
  async getPublicIndex(req, res) {
    try {
      const page = await faqService.getPublicIndex(req.query);
      return res.status(200).json({ success: true, data: page });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/faq/:id - KHÔNG tăng lượt xem (chỉ trang mới tăng). */
  async getPublicDetail(req, res) {
    try {
      const data = await faqService.getPublicDetail(req.params.id, { countView: false });
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * POST /api/v1/faq/:id/helpful
   *
   * KHÔNG có requireAuthApi: khách cũng được đánh giá. Việc chặn bấm lại do
   * service lo (khoá theo tài khoản hoặc theo IP).
   */
  async voteHelpful(req, res) {
    try {
      const result = await faqService.voteHelpful(req.params.id, bodyOf(req).helpful, {
        access: req.faqAccess,
        ipAddress: contextOf(req).ipAddress
      });
      return res.status(200).json({
        success: true,
        message: 'Thank you for your feedback.',
        data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // C. API CÔNG KHAI - ĐẶT CÂU HỎI
  // ==================================================================

  /** GET /api/v1/faq/questions/captcha - thử thách chống spam cho khách. */
  async getCaptcha(req, res) {
    try {
      return res.status(200).json({ success: true, data: await faqQuestionService.issueCaptcha() });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/faq/questions - khách và thành viên đều gọi được. */
  async createQuestion(req, res) {
    try {
      const result = await faqQuestionService.submit(
        bodyOf(req), req.faqAccess, contextOf(req)
      );

      // Nói THẬT khi câu hỏi được gộp vào một nhóm sẵn có: người gửi vẫn có mã
      // phiếu riêng, nhưng đây không phải một phiếu mới hoàn toàn.
      const message = result.isDuplicate
        ? `Thanks — others have asked this too. Your question was added to an existing topic (${result.ticketNumber}).`
        : `Thank you for your question. Your ticket number is ${result.ticketNumber}.`;

      return res.status(201).json({ success: true, message, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/faq/questions/mine */
  async getMyQuestions(req, res) {
    try {
      const result = await faqQuestionService.findAllForOwner(req.query, req.faqAccess);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/faq/questions/:id/withdraw */
  async withdrawQuestion(req, res) {
    try {
      const question = await faqQuestionService.withdraw(req.params.id, req.faqAccess);
      return res.status(200).json({
        success: true,
        message: 'Your question has been withdrawn.',
        data: question
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // D. API QUẢN TRỊ - FAQ
  // ==================================================================

  /** GET /api/v1/faq/admin */
  async getAllForAdmin(req, res) {
    try {
      const result = await faqService.findAllForAdmin(req.query, req.faqAccess);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/faq/admin/summary
   *
   * Ghép số liệu của CẢ HAI nửa module - FAQ đã xuất bản và hàng chờ câu hỏi -
   * để trang quản trị chỉ gọi một lần.
   */
  async getSummary(req, res) {
    try {
      const [faq, questions] = await Promise.all([
        faqService.getSummary(req.faqAccess),
        faqQuestionService.getSummary(req.faqAccess)
      ]);
      return res.status(200).json({ success: true, data: { faq, questions } });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/faq/admin/:id */
  async getByIdForAdmin(req, res) {
    try {
      const faq = await faqService.getByIdForAdmin(req.params.id, req.faqAccess);
      return res.status(200).json({ success: true, data: faq });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/faq */
  async createFaq(req, res) {
    try {
      const faq = await faqService.create(bodyOf(req), req.faqAccess);
      return res.status(201).json({ success: true, message: 'FAQ created.', data: faq });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/faq/:id */
  async updateFaq(req, res) {
    try {
      const faq = await faqService.update(req.params.id, bodyOf(req), req.faqAccess);
      return res.status(200).json({ success: true, message: 'FAQ updated.', data: faq });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * PATCH /api/v1/faq/:id/status - Publish / Unpublish / Hide / Archive.
   *
   * Bốn thao tác đề bài liệt kê đều là ĐỔI TRẠNG THÁI, nên chúng dùng chung một
   * endpoint thay vì bốn endpoint gần giống nhau.
   *
   * Khi một mục sinh ra từ Question Queue được XUẤT BẢN, câu hỏi gốc mới được
   * đánh dấu 'converted' - đó là thời điểm nó thật sự có câu trả lời công khai.
   */
  async changeFaqStatus(req, res) {
    try {
      const faq = await faqService.changeStatus(
        req.params.id, bodyOf(req).status, req.faqAccess
      );

      if (faq.isPublished && faq.sourceQuestionId) {
        await faqQuestionService.markConverted(faq.sourceQuestionId, req.faqAccess);
      }

      return res.status(200).json({
        success: true,
        message: `FAQ ${faq.statusLabel.toLowerCase()}.`,
        data: faq
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/faq/bulk */
  async faqBulkAction(req, res) {
    try {
      const result = await faqService.bulkAction(
        bodyOf(req).ids, bodyOf(req).action, req.faqAccess
      );
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** DELETE /api/v1/faq/:id - chuyển vào Thùng rác (Epic 1, Sprint B 3.1). */
  async removeFaq(req, res) {
    try {
      const result = await faqService.remove(req.params.id, req.faqAccess);
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ------------------------------------------------------------------
  // Vòng đời. Controller không tự đổi trạng thái - service -> adapter -> engine.
  // ------------------------------------------------------------------

  /** GET /api/v1/faq/trash */
  async getFaqTrash(req, res) {
    try {
      const rows = await faqService.findTrash(req.faqAccess, { category: req.query.category });
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/faq/:id/restore */
  async restoreFaq(req, res) {
    try {
      const result = await faqService.restore(req.params.id, req.faqAccess);
      return res.status(200).json({ success: true, message: 'FAQ restored.', data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** DELETE /api/v1/faq/:id/purge - xoá vĩnh viễn, không hoàn tác được. */
  async purgeFaq(req, res) {
    try {
      const result = await faqService.purge(req.params.id, req.faqAccess);
      return res.status(200).json({
        success: true, message: 'FAQ permanently deleted.', data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/faq/:id/timeline */
  async getFaqTimeline(req, res) {
    try {
      const rows = await faqService.getTimeline(req.params.id, req.faqAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // E. API QUẢN TRỊ - QUESTION QUEUE
  // ==================================================================

  /** GET /api/v1/faq/questions/admin */
  async getQuestionsForAdmin(req, res) {
    try {
      const result = await faqQuestionService.findAllForAdmin(req.query, req.faqAccess);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/faq/questions/top-asked */
  async getTopAsked(req, res) {
    try {
      const rows = await faqQuestionService.getTopAsked(req.faqAccess, { limit: req.query.limit });
      return res.status(200).json({ success: true, data: rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/faq/questions/need-review - nhóm đã chạm ngưỡng. */
  async getNeedingReview(req, res) {
    try {
      const rows = await faqQuestionService.getNeedingReview(req.faqAccess);
      return res.status(200).json({ success: true, data: rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/faq/questions/admin/:id - kèm danh sách bản trùng. */
  async getQuestionForAdmin(req, res) {
    try {
      const question = await faqQuestionService.getByIdForAdmin(req.params.id, req.faqAccess);
      return res.status(200).json({ success: true, data: question });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/faq/questions/:id/status */
  async changeQuestionStatus(req, res) {
    try {
      const question = await faqQuestionService.changeStatus(
        req.params.id, bodyOf(req).status, req.faqAccess
      );
      return res.status(200).json({ success: true, data: question });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PUT /api/v1/faq/questions/:id/note - ghi chú nội bộ. */
  async saveQuestionNote(req, res) {
    try {
      const question = await faqQuestionService.saveNote(
        req.params.id, bodyOf(req).note, req.faqAccess
      );
      return res.status(200).json({ success: true, data: question });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/faq/questions/:id/merge - gộp câu hỏi này vào một nhóm khác. */
  async mergeQuestion(req, res) {
    try {
      const question = await faqQuestionService.merge(
        req.params.id, bodyOf(req).targetId, req.faqAccess
      );
      return res.status(200).json({
        success: true,
        message: 'Questions merged.',
        data: question
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/faq/questions/:id/convert - dựng FAQ NHÁP từ câu hỏi. */
  async convertQuestion(req, res) {
    try {
      const result = await faqQuestionService.convertToFaq(
        req.params.id, bodyOf(req), req.faqAccess
      );
      return res.status(201).json({
        success: true,
        message: 'A FAQ draft was created. Review and publish it when it is ready.',
        data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** POST /api/v1/faq/questions/bulk */
  async questionBulkAction(req, res) {
    try {
      const result = await faqQuestionService.bulkAction(
        bodyOf(req).ids, bodyOf(req).action, req.faqAccess
      );
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** DELETE /api/v1/faq/questions/:id - xoá mềm. */
  // ------------------------------------------------------------------
  // Vòng đời của Question Queue (Epic 1, Sprint B Phần 3.4).
  // KHÔNG có purge: câu hỏi không bao giờ bị xoá vĩnh viễn.
  // ------------------------------------------------------------------

  /** GET /api/v1/faq/questions/trash */
  async getQuestionTrash(req, res) {
    try {
      const rows = await faqQuestionService.findTrash(req.faqAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/faq/questions/:id/restore */
  async restoreQuestion(req, res) {
    try {
      const result = await faqQuestionService.restore(req.params.id, req.faqAccess);
      return res.status(200).json({ success: true, message: 'Question restored.', data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/faq/questions/:id/lifecycle */
  async getQuestionLifecycle(req, res) {
    try {
      const rows = await faqQuestionService.getLifecycleTimeline(req.params.id, req.faqAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async removeQuestion(req, res) {
    try {
      const result = await faqQuestionService.remove(req.params.id, req.faqAccess);
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ==================================================================
  // F. API QUẢN TRỊ - CẤU HÌNH
  // ==================================================================

  /** GET /api/v1/faq/settings */
  async getSettings(req, res) {
    try {
      const settings = await faqQuestionService.getSettingsForAdmin(req.faqAccess);
      return res.status(200).json({ success: true, data: settings });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** PATCH /api/v1/faq/settings - ngưỡng gộp trùng + FAQ nháp tự động. */
  async updateSettings(req, res) {
    try {
      const settings = await faqQuestionService.updateSettings(bodyOf(req), req.faqAccess);
      return res.status(200).json({
        success: true,
        message: 'Settings saved.',
        data: settings
      });
    } catch (error) {
      return sendError(res, error);
    }
  }
}

module.exports = new FaqController();
