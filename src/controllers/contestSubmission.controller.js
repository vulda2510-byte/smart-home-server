'use strict';
const fs = require('fs');
const submissionService = require('../services/contestSubmission.service');
const { stripInternalLifecycleFields } = require('../utils/lifecycleFields');

/**
 * KHÔNG import Model và KHÔNG import Repository ở tầng này - chỉ gọi service,
 * đúng chuỗi Routes -> Validators -> Controllers -> Services -> Repositories.
 */

function renderUpgradeRequired(res, message) {
  return res.status(403).render('error', {
    title: 'Members Only - James Thew',
    message: message || 'Bạn cần nâng cấp gói tài khoản để sử dụng tính năng này.'
  });
}

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('contestSubmission.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback
  });
}

/**
 * Lỗi -> trang lỗi tương ứng (dùng chung cho các route render).
 *
 * TRẢ VỀ true/false chứ không trả về kết quả của res.render()/res.redirect():
 * hai hàm đó đều trả undefined, nên nếu dùng giá trị của chúng làm cờ "đã xử
 * lý" thì handler sẽ chạy tiếp xuống next(error) và Express phản hồi lần thứ
 * hai -> ERR_HTTP_HEADERS_SENT.
 */
function renderError(res, error, notFoundMessage) {
  if (error.status === 404) {
    res.status(404).render('error', {
      title: 'Not Found - James Thew',
      message: notFoundMessage
    });
    return true;
  }
  if (error.status === 400) {
    res.status(400).render('error', {
      title: 'Contest Closed - James Thew',
      message: error.message
    });
    return true;
  }
  if (error.status === 403) {
    renderUpgradeRequired(res, error.message);
    return true;
  }
  if (error.status === 401) {
    res.redirect('/login');
    return true;
  }
  return false;
}

class ContestSubmissionController {
  // ==================================================================
  // A. TRANG WEB (EJS)
  // ==================================================================

  /**
   * GET /contests/:id/enter - form Nộp bài.
   * Nếu người dùng đã có bài trong cuộc thi này thì chuyển thẳng sang form Sửa,
   * để quy tắc "một người một bài" hiển thị đúng thay vì báo lỗi trùng.
   */
  async renderCreateForm(req, res, next) {
    try {
      const access = req.contestAccess;
      submissionService.assertCanSubmit(access);

      const contest = await submissionService.assertContestAcceptsEntries(req.params.id, access);
      const mine = await submissionService.findMineForContest(contest.id, access);
      if (mine) return res.redirect(`/contests/entries/${mine.id}/edit`);

      res.render('contests/contest-entry-form', {
        title: `Enter ${contest.title} - James Thew`,
        mode: 'create',
        entry: null,
        contest: stripInternalLifecycleFields(contest.toJSON ? contest.toJSON() : contest),
        access
      });
    } catch (error) {
      const handled = renderError(res, error, 'Cuộc thi bạn tìm không tồn tại.');
      if (handled) return;
      console.error('contestSubmission.controller.renderCreateForm error:', error);
      next(error);
    }
  }

  // GET /contests/entries/:id/edit - form Sửa bài dự thi.
  async renderEditForm(req, res, next) {
    try {
      const entry = await submissionService.getEditableSubmission(req.params.id, req.contestAccess);

      res.render('contests/contest-entry-form', {
        title: `Edit ${entry.title} - James Thew`,
        mode: 'edit',
        entry: stripInternalLifecycleFields(entry.toJSON()),
        contest: entry.contest ? stripInternalLifecycleFields(entry.contest.toJSON()) : null,
        access: req.contestAccess
      });
    } catch (error) {
      const handled = renderError(res, error, 'Bài dự thi bạn muốn sửa không tồn tại.');
      if (handled) return;
      console.error('contestSubmission.controller.renderEditForm error:', error);
      next(error);
    }
  }

  // GET /contests/entries/detail/:id - trang chi tiết bài dự thi.
  async renderDetail(req, res, next) {
    try {
      const result = await submissionService.findByIdForViewer(req.params.id, req.contestAccess);

      if (result.state === 'not_found') {
        return res.status(404).render('error', {
          title: 'Entry Not Found - James Thew',
          message: 'Bài dự thi bạn tìm không tồn tại hoặc chưa được duyệt.'
        });
      }

      res.render('contests/contest-entry-detail', {
        title: `${result.submission.title} - James Thew`,
        entry: stripInternalLifecycleFields(result.submission.toJSON()),
        canManage: result.canManage,
        canModerate: result.canModerate,
        access: req.contestAccess
      });
    } catch (error) {
      console.error('contestSubmission.controller.renderDetail error:', error);
      next(error);
    }
  }

  // ==================================================================
  // B. API (JSON)
  // ==================================================================

  /**
   * GET /api/v1/contest-entries
   * Hỗ trợ ?contest_id= cho danh sách bài trong một cuộc thi.
   * Phạm vi bắt buộc (chỉ bài đã duyệt / bài của chính mình) do service dựng.
   */
  async getAll(req, res) {
    try {
      const result = await submissionService.findAllForViewer(req.query, req.contestAccess);
      return res.status(200).json({
        success: true,
        data: result.rows,
        total: result.count,
        access: {
          isAuthenticated: req.contestAccess.isAuthenticated,
          canSubmit: req.contestAccess.canAuthor
        }
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/contest-entries/admin - danh sách đầy đủ cho trang quản trị.
  async getAllForAdmin(req, res) {
    try {
      const result = await submissionService.findAllForAdmin(req.query, req.contestAccess);
      return res.status(200).json({ success: true, data: result.rows, total: result.count });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/contest-entries/mine - bài dự thi của chính người gọi.
  async getMine(req, res) {
    try {
      const rows = await submissionService.findMineForProfile(
        req.contestAccess.userId, req.contestAccess
      );
      return res.status(200).json({ success: true, data: rows, total: rows.length });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // GET /api/v1/contest-entries/:id
  async getById(req, res) {
    try {
      const result = await submissionService.findByIdForViewer(req.params.id, req.contestAccess);
      if (result.state === 'not_found') {
        return res.status(404).json({ success: false, message: 'Entry not found' });
      }
      return res.status(200).json({
        success: true,
        data: result.submission,
        canManage: result.canManage,
        canModerate: result.canModerate
      });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * POST /api/v1/contests/:id/entries - nộp bài.
   * Toàn bộ quy tắc (quyền, hạn chót, trạng thái cuộc thi, trùng bài) nằm
   * trong service nên trang web và API không thể lệch nhau.
   */
  async create(req, res) {
    try {
      const entry = await submissionService.create(req.params.id, req.body, req.contestAccess);
      return res.status(201).json({ success: true, data: entry });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PUT /api/v1/contest-entries/:id - chỉ chủ bài hoặc admin.
  async update(req, res) {
    try {
      const entry = await submissionService.update(req.params.id, req.body, req.contestAccess);
      return res.status(200).json({ success: true, data: entry });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // DELETE /api/v1/contest-entries/:id - chỉ chủ bài hoặc admin (soft delete).
  async delete(req, res) {
    try {
      await submissionService.delete(req.params.id, req.contestAccess);
      return res.status(204).send();
    } catch (error) {
      return sendError(res, error);
    }
  }

  // ------------------------------------------------------------------
  // Vòng đời (Epic 1, Sprint B Phần 3.6). KHÔNG có purge: bài dự thi không bao
  // giờ bị xoá vĩnh viễn - xem contestEntryLifecycle.adapter.
  // ------------------------------------------------------------------

  /** PATCH /api/v1/contest-submissions/:id/restore */
  async restore(req, res) {
    try {
      const result = await submissionService.restore(req.params.id, req.contestAccess);
      return res.status(200).json({ success: true, message: 'Entry restored.', data: result });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/contest-submissions/:id/lifecycle */
  async getLifecycleTimeline(req, res) {
    try {
      const rows = await submissionService.getLifecycleTimeline(req.params.id, req.contestAccess);
      return res.status(200).json({ success: true, count: rows.length, rows });
    } catch (error) {
      return sendError(res, error);
    }
  }

  // PATCH /api/v1/contest-entries/:id/status - duyệt / từ chối (chỉ admin).
  async moderate(req, res) {
    try {
      const entry = await submissionService.moderate(
        req.params.id, req.body.status, req.contestAccess
      );
      return res.status(200).json({ success: true, data: entry });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * POST /api/v1/contest-entries/image - tải ảnh cho bài dự thi.
   * Quyền tải ảnh giống quyền nộp bài, nên dùng lại assertCanSubmit.
   * Multer đã ghi tệp trước khi handler chạy -> không đủ quyền thì xoá tệp.
   */
  async uploadImage(req, res) {
    try {
      submissionService.assertCanSubmit(req.contestAccess);

      if (!req.file) {
        return res.status(400).json({ success: false, message: 'Please select an image file.' });
      }

      return res.status(200).json({
        success: true,
        message: 'Image uploaded.',
        url: `/uploads/contest-entries/${req.file.filename}`
      });
    } catch (error) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return sendError(res, error);
    }
  }
}

const controller = new ContestSubmissionController();

module.exports = {
  renderCreateForm: controller.renderCreateForm.bind(controller),
  renderEditForm: controller.renderEditForm.bind(controller),
  renderDetail: controller.renderDetail.bind(controller),
  getAll: controller.getAll.bind(controller),
  getAllForAdmin: controller.getAllForAdmin.bind(controller),
  getMine: controller.getMine.bind(controller),
  getById: controller.getById.bind(controller),
  create: controller.create.bind(controller),
  update: controller.update.bind(controller),
  delete: controller.delete.bind(controller),
  moderate: controller.moderate.bind(controller),
  uploadImage: controller.uploadImage.bind(controller),
  // Vòng đời (Epic 1, Sprint B Phần 3.6). KHÔNG có purge.
  restore: controller.restore.bind(controller),
  getLifecycleTimeline: controller.getLifecycleTimeline.bind(controller)
};
