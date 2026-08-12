'use strict';
const fs = require('fs');
const contestService = require('../services/contest.service');
const { stripInternalLifecycleFields } = require('../utils/lifecycleFields');

/**
 * KHÔNG import Model ở tầng này.
 *
 * Trước sprint này controller tự gọi thẳng Contest / Comment / Like / User và
 * chứa cả logic nghiệp vụ (kiểm tra quyền theo role, sinh slug, ghép comment).
 * Toàn bộ đã chuyển xuống service + repository, đúng chuỗi
 * Routes -> Validators -> Controllers -> Services -> Repositories -> Models
 * mà Recipes và Tips đang dùng.
 */

// Trang từ chối truy cập kèm lời mời nâng cấp - dùng chung markup 'error'.
function renderUpgradeRequired(res, message) {
  return res.status(403).render('error', {
    title: 'Members Only - James Thew',
    message: message || 'Bạn cần nâng cấp gói tài khoản để sử dụng tính năng này.'
  });
}

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('contest.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback
  });
}

class ContestController {
  // ==================================================================
  // A. TRANG WEB (EJS)
  // ==================================================================

  // GET /contests/list - danh sách cuộc thi (bộ lọc do JS gọi API).
  async renderList(req, res, next) {
    try {
      const categories = await contestService.getCategories();
      res.render('contests/contests-list', {
        title: 'All Culinary Contests | JamesThew',
        categories,
        statusOptions: contestService.statusOptions,
        typeOptions: contestService.typeOptions,
        scaleOptions: contestService.scaleOptions,
        access: req.contestAccess
      });
    } catch (error) {
      console.error('contest.controller.renderList error:', error);
      next(error);
    }
  }

  /**
   * GET /contests/detail/:id - trang chi tiết cuộc thi.
   *
   * Controller mỏng: nó chỉ DỊCH ba trạng thái mà service trả về sang ba phản
   * hồi HTTP. Quyết định "được xem hay không" hoàn toàn nằm ở
   * contestService.applyDetailPolicy - view không tự suy luận gì.
   *
   *   not_found -> 404 trang lỗi chuẩn
   *   blocked   -> 200 trang chặn (cuộc thi có thật nhưng đã bị gỡ)
   *   ok        -> 200 trang chi tiết như cũ
   */
  async renderDetail(req, res, next) {
    try {
      const result = await contestService.findByIdForViewer(req.params.id, req.contestAccess);

      if (result.state === 'not_found') {
        return res.status(404).render('error', {
          title: 'Contest Not Found - James Thew',
          message: 'Cuộc thi bạn tìm không tồn tại.'
        });
      }

      // 200 chứ KHÔNG phải 404: cuộc thi có tồn tại, chỉ là đã bị gỡ. Trang này
      // không chứa bất kỳ nút bấm hay dữ liệu nào của cuộc thi.
      if (result.state === 'blocked') {
        return res.status(200).render('contests/contest-blocked', {
          title: 'Contest Unavailable - James Thew',
          banReason: result.banReason
        });
      }

      return res.render('contests/contest-detail', {
        title: `${result.contest.title} - James Thew`,
        contestId: req.params.id
      });
    } catch (error) {
      console.error('contest.controller.renderDetail error:', error);
      next(error);
    }
  }

  // GET /contests/new - form Tạo cuộc thi.
  async renderCreateForm(req, res, next) {
    try {
      contestService.assertCanAuthor(req.contestAccess);
      const categories = await contestService.getCategories();

      res.render('contests/contest-form', {
        title: 'Host a Contest - James Thew',
        mode: 'create',
        contest: null,
        categories,
        selectedCategoryIds: [],
        statusOptions: contestService.statusOptions,
        publishStatusOptions: contestService.publishStatusOptions,
        typeOptions: contestService.typeOptions,
        scaleOptions: contestService.scaleOptions,
        access: req.contestAccess
      });
    } catch (error) {
      if (error.status === 403) return renderUpgradeRequired(res, error.message);
      if (error.status === 401) return res.redirect('/login');
      console.error('contest.controller.renderCreateForm error:', error);
      next(error);
    }
  }

  // GET /contests/:id/edit - form Sửa (service tự chặn nếu không phải chủ / admin).
  async renderEditForm(req, res, next) {
    try {
      const [contest, categories] = await Promise.all([
        contestService.getEditableContest(req.params.id, req.contestAccess),
        contestService.getCategories()
      ]);

      res.render('contests/contest-form', {
        title: `Edit ${contest.title} - James Thew`,
        mode: 'edit',
        contest: stripInternalLifecycleFields(contest.toJSON()),
        categories,
        selectedCategoryIds: (contest.categories || []).map(c => c.id),
        statusOptions: contestService.statusOptions,
        publishStatusOptions: contestService.publishStatusOptions,
        typeOptions: contestService.typeOptions,
        scaleOptions: contestService.scaleOptions,
        access: req.contestAccess
      });
    } catch (error) {
      if (error.status === 404) {
        return res.status(404).render('error', {
          title: 'Contest Not Found - James Thew',
          message: 'Cuộc thi bạn muốn sửa không tồn tại.'
        });
      }
      if (error.status === 403) return renderUpgradeRequired(res, error.message);
      if (error.status === 401) return res.redirect('/login');
      console.error('contest.controller.renderEditForm error:', error);
      next(error);
    }
  }

  // ==================================================================
  // B. API (JSON)
  // ==================================================================

  /**
   * GET /api/v1/contests
   * Bộ lọc từ query string chỉ được thu hẹp kết quả; phạm vi bắt buộc
   * (published / bản nháp của chính mình) do service dựng từ quyền người xem.
   */
  async getAll(req, res) {
    try {
      const result = await contestService.findAllForViewer(req.query, req.contestAccess);
      return res.status(200).json({
        success: true,
        data: result.rows,
        total: result.count,
        access: {
          isAuthenticated: req.contestAccess.isAuthenticated,
          canAuthor: req.contestAccess.canAuthor
        }
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/contests/categories - danh mục dùng chung với Recipes/Tips.
  async getCategories(req, res) {
    try {
      const categories = await contestService.getCategories();
      return res.status(200).json({ success: true, data: categories });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/contests/mine - cuộc thi của chính người gọi (kể cả bản nháp).
  async getMine(req, res) {
    try {
      const rows = await contestService.findMineForProfile(
        req.contestAccess.userId, req.contestAccess
      );
      return res.status(200).json({ success: true, data: rows, total: rows.length });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ------------------------------------------------------------------
  // Quản trị cuộc thi (Sprint 4). Quyền do service kiểm tra (assertIsAdmin) -
  // controller không có nhánh phân quyền riêng.
  // ------------------------------------------------------------------

  // GET /api/v1/contests/admin - danh sách đầy đủ cho trang quản trị.
  async getAllForAdmin(req, res) {
    try {
      const result = await contestService.findAllForAdmin(req.query, req.contestAccess);
      return res.status(200).json({ success: true, data: result.rows, total: result.count });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/contests/admin/summary - thẻ tóm tắt đầu trang.
  async getAdminSummary(req, res) {
    try {
      const summary = await contestService.getAdminSummary(req.contestAccess);
      return res.status(200).json({ success: true, data: summary });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // POST /api/v1/contests/admin/bulk - thao tác hàng loạt.
  async bulkAction(req, res) {
    try {
      const result = await contestService.bulkAdminAction(
        req.body.action, req.body.ids, { reason: req.body.reason }, req.contestAccess
      );
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ------------------------------------------------------------------
  // Chấm giải & trao giải (Sprint 5). Toàn bộ quy tắc nằm ở service.
  // ------------------------------------------------------------------

  // GET /api/v1/contests/:id/winners - công khai (service áp chính sách xem).
  async getWinners_ForContest(req, res) {
    try {
      const result = await contestService.getWinnersForContest(req.params.id, req.contestAccess);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PUT /api/v1/contests/:id/winners/:rank - chốt / thay giải (chỉ admin).
  async setWinner(req, res) {
    try {
      const result = await contestService.setWinner(
        req.params.id,
        { rank: req.params.rank, submission_id: req.body.submission_id, prize: req.body.prize },
        req.contestAccess
      );
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // DELETE /api/v1/contests/:id/winners/:rank - gỡ giải (chỉ admin).
  async removeWinner(req, res) {
    try {
      const result = await contestService.removeWinner(
        req.params.id, req.params.rank, req.contestAccess
      );
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ------------------------------------------------------------------
  // Contest Winner Announcement (Sprint 5 completion pass). Chỉ admin - quyền
  // do contestService.assertIsAdmin kiểm tra, controller không tự chặn.
  // ------------------------------------------------------------------

  // GET /api/v1/contests/:id/winners/:rank/announcement - xem trước.
  async getWinnerAnnouncementPreview(req, res) {
    try {
      const preview = await contestService.getWinnerAnnouncementPreview(
        req.params.id, req.params.rank, req.contestAccess
      );
      return res.status(200).json({ success: true, data: preview });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/contests/:id/winners/:rank/announcement/publish - phát hành.
  async publishWinnerAnnouncement(req, res) {
    try {
      const data = await contestService.publishWinnerAnnouncement(
        req.params.id, req.params.rank, req.contestAccess, { channel: req.body ? req.body.channel : undefined }
      );
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/contests/:id - chi tiết (kèm comment / like như trước).
  async getById(req, res) {
    try {
      const payload = await contestService.getContestDetailPayload(
        req.params.id, req.contestAccess
      );
      if (!payload) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy cuộc thi' });
      }

      /**
       * Cuộc thi bị khoá: trả 200 kèm cờ `blocked` và ĐÚNG lý do khoá, không
       * kèm bất kỳ dữ liệu nào của cuộc thi.
       *
       * Không dùng 404 ở đây vì cuộc thi CÓ THẬT và người dùng cần biết nó đã
       * bị gỡ; nhưng cũng không trả nội dung, nên client không còn gì để vẽ.
       */
      if (payload.blocked) {
        return res.status(200).json({
          success: true,
          blocked: true,
          banReason: payload.banReason,
          data: null
        });
      }

      return res.status(200).json({ success: true, data: payload });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/contests/winners
  async getWinners(req, res) {
    try {
      const winners = await contestService.getWinners(req.query);
      return res.status(200).json({ success: true, data: winners });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // POST /api/v1/contests - author_id luôn lấy từ phiên đăng nhập.
  async create(req, res) {
    try {
      const contest = await contestService.create(req.body, req.contestAccess, {
        todayDate: req.todayDate,
        record: req.dailyLimitRecord
      });
      return res.status(201).json({ success: true, data: contest });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PUT /api/v1/contests/:id - chỉ chủ sở hữu hoặc admin.
  async update(req, res) {
    try {
      const contest = await contestService.update(req.params.id, req.body, req.contestAccess);
      return res.status(200).json({ success: true, data: contest });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // DELETE /api/v1/contests/:id - chỉ chủ sở hữu hoặc admin (soft delete).
  async delete(req, res) {
    try {
      await contestService.delete(req.params.id, req.contestAccess);
      return res.status(204).send();
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ------------------------------------------------------------------
  // Vòng đời (Epic 1, Sprint B Phần 3.6).
  // Controller KHÔNG tự ghi trạng thái - service -> adapter -> engine.
  // ------------------------------------------------------------------

  /** PATCH /api/v1/contests/:id/restore */
  async restore(req, res) {
    try {
      const result = await contestService.restore(req.params.id, req.contestAccess);
      return res.status(200).json({ success: true, message: 'Contest restored.', data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** DELETE /api/v1/contests/:id/purge - adapter chặn khi còn bảng vàng / bài dự thi. */
  async purge(req, res) {
    try {
      const result = await contestService.purge(req.params.id, req.contestAccess);
      return res.status(200).json({
        success: true, message: 'Contest permanently deleted.', data: result
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/contests/:id/lifecycle */
  async getLifecycleTimeline(req, res) {
    try {
      const rows = await contestService.getLifecycleTimeline(req.params.id, req.contestAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * POST /api/v1/contests/image - tải ảnh đại diện.
   * Quyền tải ảnh giống quyền tạo cuộc thi, nên dùng lại assertCanAuthor.
   * Multer đã ghi tệp trước khi handler chạy -> không đủ quyền thì xoá tệp đi.
   */
  async uploadImage(req, res) {
    try {
      contestService.assertCanAuthor(req.contestAccess);

      if (!req.file) {
        return res.status(400).json({ success: false, message: 'Please select an image file.' });
      }

      return res.status(200).json({
        success: true,
        message: 'Image uploaded.',
        url: `/uploads/contests/${req.file.filename}`
      });
    } catch (error) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return sendError(res, error);
    }
  }

  // ==================================================================
  // C. CÁC HÀNH ĐỘNG CÓ SẴN (Sprint 2/5 sẽ hoàn thiện tiếp)
  // ==================================================================

  /**
   * POST /api/v1/contests/:id/submit - đường dẫn CŨ để nộp bài.
   *
   * Uỷ quyền hoàn toàn cho contestSubmissionService.create, tức là dùng CHUNG
   * mọi quy tắc với '/:id/entries': quyền, hạn chót, trạng thái cuộc thi và
   * chống trùng bài. Trước đây handler này ghi thẳng vào bảng mà không kiểm tra
   * gì cả.
   */
  async submitEntry(req, res) {
    try {
      const submissionService = require('../services/contestSubmission.service');
      const entry = await submissionService.create(req.params.id, req.body, req.contestAccess);
      return res.status(201).json({ success: true, data: entry });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async toggleLike(req, res) {
    try {
      const target = req.body.target_id || req.body.contest_id;
      const result = await contestService.findByIdForViewer(target, req.contestAccess);
      // state !== 'ok' gộp cả 'not_found' lẫn 'blocked': không ai thích được
      // một cuộc thi đã bị khoá.
      if (result.state !== 'ok') {
        return res.status(404).json({ success: false, message: 'Không tìm thấy cuộc thi' });
      }

      const { liked } = await contestService.toggleLike(
        req.contestAccess.userId, result.contest.id, 'contest'
      );
      const totalLikes = await contestService.countContestLikes(result.contest.id);

      return res.status(200).json({
        success: true,
        message: liked ? 'Đã thích cuộc thi' : 'Đã bỏ thích',
        data: { isLiked: liked, totalLikes }
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  async addComment(req, res) {
    try {
      const { target_id, target_type, content } = req.body;
      if (!content || !String(content).trim()) {
        return res.status(400).json({ success: false, message: 'Nội dung bình luận không được để trống' });
      }

      let resolvedTarget = target_id;
      if (!target_type || target_type === 'contest') {
        const result = await contestService.findByIdForViewer(target_id, req.contestAccess);
        // Trước đây chỉ gán lại id khi 'ok' rồi VẪN chạy tiếp, nên một cuộc thi
        // bị khoá (hoặc không tồn tại) vẫn nhận được bình luận. Nay chặn hẳn.
        if (result.state !== 'ok') {
          return res.status(404).json({ success: false, message: 'Không tìm thấy cuộc thi' });
        }
        resolvedTarget = result.contest.id;
      }

      const comment = await contestService.addComment(
        {
          target_id: String(resolvedTarget),
          target_type: target_type || 'contest',
          content: String(content).trim()
        },
        req.contestAccess.userId,
        { todayDate: req.todayDate, record: req.dailyLimitRecord }
      );

      return res.status(201).json({ success: true, data: comment });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * PATCH /api/v1/contests/:id/ban
   *
   * `banned` có giá trị -> đặt TƯỜNG MINH (nút Ban / Unban của trang quản trị).
   * `banned` để trống -> ĐẢO trạng thái, giữ nguyên hành vi cũ của endpoint.
   */
  async toggleBan(req, res) {
    try {
      const wanted = req.body.banned;
      const contest = wanted === undefined
        ? await contestService.toggleBanContest(req.params.id, req.body.reason)
        : await contestService.setBanState(
          req.params.id,
          wanted === true || wanted === 'true',
          req.body.reason,
          req.contestAccess
        );

      if (!contest) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy cuộc thi' });
      }
      return res.status(200).json({
        success: true,
        message: contest.is_banned ? 'Đã khóa cuộc thi' : 'Đã mở khóa cuộc thi',
        data: contest
      });
    } catch (error) {
      return sendError(res, error);
    }
  }
}

const controller = new ContestController();

module.exports = {
  renderList: controller.renderList.bind(controller),
  renderDetail: controller.renderDetail.bind(controller),
  renderCreateForm: controller.renderCreateForm.bind(controller),
  renderEditForm: controller.renderEditForm.bind(controller),
  getAll: controller.getAll.bind(controller),
  getCategories: controller.getCategories.bind(controller),
  getMine: controller.getMine.bind(controller),
  getAllForAdmin: controller.getAllForAdmin.bind(controller),
  getAdminSummary: controller.getAdminSummary.bind(controller),
  bulkAction: controller.bulkAction.bind(controller),
  getById: controller.getById.bind(controller),
  getWinners: controller.getWinners.bind(controller),
  getWinnersForContest: controller.getWinners_ForContest.bind(controller),
  setWinner: controller.setWinner.bind(controller),
  removeWinner: controller.removeWinner.bind(controller),
  getWinnerAnnouncementPreview: controller.getWinnerAnnouncementPreview.bind(controller),
  publishWinnerAnnouncement: controller.publishWinnerAnnouncement.bind(controller),
  create: controller.create.bind(controller),
  update: controller.update.bind(controller),
  delete: controller.delete.bind(controller),
  uploadImage: controller.uploadImage.bind(controller),
  submitEntry: controller.submitEntry.bind(controller),
  toggleLike: controller.toggleLike.bind(controller),
  addComment: controller.addComment.bind(controller),
  toggleBan: controller.toggleBan.bind(controller),
  // Vòng đời (Epic 1, Sprint B Phần 3.6)
  restore: controller.restore.bind(controller),
  purge: controller.purge.bind(controller),
  getLifecycleTimeline: controller.getLifecycleTimeline.bind(controller),
  // Tên cũ vẫn được giữ để route/trang nào còn gọi thì không gãy.
  renderContestListPage: controller.renderList.bind(controller)
};
