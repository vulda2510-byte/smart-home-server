'use strict';
const moderationService = require('../services/moderation.service');
const { rawFilters } = require('../validators/moderation.validator');
const profileService = require('../services/profile.service');
const navigationService = require('../services/navigation.service');

/**
 * Moderation Center - API quản trị (Epic 1, Sprint C Phần 2, Nhiệm vụ 8).
 *
 * CHỈ JSON. Không render trang nào: Sprint C Phần 2 là nền backend, Trash Center
 * và bảng điều khiển là việc của Sprint sau.
 *
 * Controller không import Model và không import Repository - đúng chuỗi
 * Routes -> Validators -> Controllers -> Services -> Repositories đang dùng khắp
 * dự án.
 *
 * SPRINT C PHẦN 2.5, Nhiệm vụ 11: controller KHÔNG dựng DTO. Nó nhận DTO đã đóng
 * băng từ service, bọc vào phong bì `{ success: true, ... }` rồi gửi đi. Không
 * một trường nào được thêm, bớt hay đổi tên ở tầng này - nếu được phép thì hợp
 * đồng sẽ có nơi thứ hai định nghĩa, đúng thứ Sprint 2.5 tồn tại để chấm dứt.
 */

function sendError(res, error, fallback = 'Internal server error') {
  const status = error && error.status ? error.status : 500;
  if (status >= 500) {
    console.error('moderation.controller error:', error);
  }
  return res.status(status).json({
    success: false,
    message: (error && error.message) || fallback,
    ...(error && error.code ? { code: error.code } : {})
  });
}

/**
 * Người thao tác, dựng từ req.user do auth.middleware gắn.
 *
 * Router đã chốt authorize('admin') nên isAdmin ở đây luôn đúng; vẫn tính lại
 * thay vì mặc định true, để service tự đứng vững nếu sau này có đường gọi khác.
 */
function accessOf(req) {
  const user = req.user || null;
  return {
    userId: user ? user.id : null,
    role: user ? user.role : null,
    isAdmin: !!user && user.role === 'admin'
  };
}

/** Phong bì chung. DTO đi vào nguyên vẹn, chỉ thêm đúng cờ `success`. */
function ok(res, dto) {
  return res.status(200).json({ success: true, ...dto });
}

/**
 * Bộ dữ liệu VỎ dùng chung cho mọi trang Moderation (Sprint C Phần 3 và 4).
 *
 * Giống hệt mọi trang quản trị khác: user, membership và sidebarNav lấy từ
 * profileService, không truy vấn lại. Trả về null khi phiên đã hỏng để phía gọi
 * chuyển hướng đăng xuất.
 */
async function loadShell(res) {
  const data = await profileService.getDashboardData(res.locals.user.id);
  if (!data) return null;
  return { ...data, sidebarNav: navigationService.buildSidebar(data.user) };
}

class ModerationController {
  // ------------------------------------------------------------------
  // A. TRANG QUẢN TRỊ (EJS) - Epic 1, Sprint C Phần 3
  // ------------------------------------------------------------------

  /**
   * GET /admin/moderation - vỏ trang Moderation Dashboard.
   *
   * CHỈ dựng khung. Không nạp sẵn một con số nào: toàn bộ dữ liệu do trang tự
   * gọi '/api/v1/admin/moderation/dashboard' MỘT lần sau khi tải. Nếu controller
   * này cũng nạp số liệu thì sẽ có hai đường cùng đọc một Dashboard DTO, và
   * trang phải quyết định tin đường nào khi hai bên lệch nhau.
   *
   * Bộ dữ liệu vỏ (user, membership, sidebarNav) giống hệt mọi trang quản trị
   * khác - lấy từ profileService, không truy vấn lại.
   */
  async renderAdminPage(req, res, next) {
    try {
      const shell = await loadShell(res);
      if (!shell) return res.redirect('/logout');

      res.render('admin/moderation', {
        ...shell,
        title: 'Moderation Dashboard - James Thew',
        activeTab: 'admin-moderation'
      });
    } catch (error) {
      console.error('moderation.controller.renderAdminPage error:', error);
      next(error);
    }
  }

  /**
   * GET /admin/moderation/queues/:queue - vỏ trang Hàng đợi (Sprint C Phần 4).
   *
   * MỘT view cho MỌI hàng đợi. Tên hàng đợi KHÔNG được kiểm tra ở đây: danh sách
   * hợp lệ là của Queue Builder, và để controller trang giữ thêm một bản sao thì
   * hai nơi sẽ lệch nhau ngay lần đầu Sprint sau thêm hàng đợi. Tên sai sẽ nhận
   * lỗi 400 kèm danh sách hợp lệ từ chính API, và trang hiển thị lỗi đó.
   */
  async renderQueuePage(req, res, next) {
    try {
      const shell = await loadShell(res);
      if (!shell) return res.redirect('/logout');

      const queueKey = req.params.queue || 'recent_lifecycle';
      // Thùng rác có đường dẫn riêng (Trash Center) - chuyển hướng thay vì vẽ
      // cùng một hàng đợi ở hai địa chỉ.
      if (queueKey === 'trash') return res.redirect('/admin/moderation/trash');

      res.render('admin/moderation-queue', {
        ...shell,
        title: 'Moderation Queue - James Thew',
        activeTab: 'admin-moderation-queues',
        queueKey,
        pinned: false,
        pageTitle: 'Moderation Queue',
        pageSubtitle: 'Every lifecycle queue the server publishes, in one screen. '
          + 'Items are acted on here; the rules stay in each module.'
      });
    } catch (error) {
      console.error('moderation.controller.renderQueuePage error:', error);
      next(error);
    }
  }

  /**
   * GET /admin/moderation/trash - Trash Center (Sprint C Phần 4).
   *
   * KHÔNG phải một trang khác: cùng view, cùng bộ lọc, chỉ ghim queue='trash'.
   * Tách ra sẽ thành hai bảng và hai chỗ phải sửa mỗi lần hợp đồng đổi.
   */
  async renderTrashPage(req, res, next) {
    try {
      const shell = await loadShell(res);
      if (!shell) return res.redirect('/logout');

      res.render('admin/moderation-queue', {
        ...shell,
        title: 'Trash Center - James Thew',
        activeTab: 'admin-moderation-trash',
        queueKey: 'trash',
        pinned: true,
        pageTitle: 'Trash Center',
        pageSubtitle: 'Everything currently in Trash, across all modules. '
          + 'Restore returns an item to its module; Purge removes it permanently.'
      });
    } catch (error) {
      console.error('moderation.controller.renderTrashPage error:', error);
      next(error);
    }
  }

  /**
   * GET /admin/moderation/items/:entityType/:entityId - chi tiết + timeline.
   *
   * Cùng lý do như trên: entityType KHÔNG kiểm tra ở đây. Sổ đăng ký là nguồn
   * duy nhất biết module nào tồn tại, và API timeline đã trả 400 kèm danh sách
   * hợp lệ.
   */
  async renderItemPage(req, res, next) {
    try {
      const shell = await loadShell(res);
      if (!shell) return res.redirect('/logout');

      res.render('admin/moderation-item', {
        ...shell,
        title: 'Moderation Item - James Thew',
        activeTab: 'admin-moderation-trash',
        entityType: req.params.entityType,
        entityId: req.params.entityId
      });
    } catch (error) {
      console.error('moderation.controller.renderItemPage error:', error);
      next(error);
    }
  }

  // ------------------------------------------------------------------
  // B. API (JSON)
  // ------------------------------------------------------------------

  /** GET /api/v1/admin/moderation/dashboard -> Dashboard DTO */
  async getDashboard(req, res) {
    try {
      const access = accessOf(req);
      const filter = moderationService.buildFilter(rawFilters(req));
      return ok(res, await moderationService.getDashboard(access, filter));
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/admin/moderation/trash -> Queue DTO */
  async getTrash(req, res) {
    return this._queue(req, res, 'trash');
  }

  /** GET /api/v1/admin/moderation/archived -> Queue DTO */
  async getArchived(req, res) {
    return this._queue(req, res, 'archived');
  }

  /** GET /api/v1/admin/moderation/activity -> Queue DTO (chỉ nhóm 'transition') */
  async getActivity(req, res) {
    return this._queue(req, res, 'recent_activity');
  }

  /** GET /api/v1/admin/moderation/queues/:queue -> Queue DTO */
  async getQueue(req, res) {
    return this._queue(req, res, req.params.queue);
  }

  /** GET /api/v1/admin/moderation/events -> Queue DTO (dòng sự kiện đầy đủ) */
  async getEvents(req, res) {
    try {
      const access = accessOf(req);
      const filter = moderationService.buildFilter(rawFilters(req));
      return ok(res, await moderationService.getEvents(access, filter));
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** GET /api/v1/admin/moderation/modules -> mảng Module DTO */
  async getModules(req, res) {
    try {
      const modules = await moderationService.listModules(accessOf(req));
      return res.status(200).json({ success: true, total: modules.length, modules });
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/admin/moderation/timeline/:entityType/:entityId -> Timeline DTO
   * Một đường cho cả 11 module (Sprint C Phần 2, Nhiệm vụ 6).
   */
  async getTimeline(req, res) {
    try {
      const access = accessOf(req);
      const filter = moderationService.buildFilter(rawFilters(req));
      return ok(res, await moderationService.getTimeline(
        req.params.entityType, req.params.entityId, access, filter
      ));
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/admin/moderation/bulk
   * Khai báo khung hàng loạt. Danh sách hành động RỖNG ở Sprint này - đó là câu
   * trả lời đúng, không phải thiếu sót.
   */
  async describeBulk(req, res) {
    try {
      return ok(res, moderationService.describeBulk(accessOf(req)));
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * POST /api/v1/admin/moderation/bulk - chạy MỘT thao tác hàng loạt.
   *
   * MỘT yêu cầu HTTP cho cả lô. Bên trong, máy chủ vẫn xử lý TỪNG mục một, vì
   * mỗi mục cần kiểm tra vòng đời, quyền và quy tắc adapter riêng - gộp lại
   * thành một câu lệnh sẽ phá đúng những thứ đó.
   *
   * LUÔN trả 200 kèm Bulk Result DTO khi lô đã chạy, kể cả khi mọi mục đều
   * hỏng: thành công một phần là kết quả hợp lệ, và trạng thái HTTP không diễn
   * tả nổi "7 xong, 3 bị từ chối". Chỉ lỗi CỦA CẢ YÊU CẦU (không đăng nhập,
   * không phải admin, hành động lạ, danh sách rỗng hoặc quá dài) mới thành mã
   * lỗi HTTP.
   */
  async runBulk(req, res) {
    try {
      const data = await moderationService.runBulk(accessOf(req), {
        items: req.body.items,
        action: req.body.action
      });
      return ok(res, data);
    } catch (error) {
      return sendError(res, error);
    }
  }

  /**
   * GET /api/v1/admin/moderation/contract
   * Toàn bộ hợp đồng: hàng đợi, module, từ vựng, trường lọc, trường sắp xếp,
   * khung hàng loạt. Giao diện dựng thanh lọc từ đây thay vì viết cứng danh sách.
   */
  async getContract(req, res) {
    try {
      return ok(res, moderationService.describeContract(accessOf(req)));
    } catch (error) {
      return sendError(res, error);
    }
  }

  /** Đường chung của mọi hàng đợi - một chỗ dựng bộ lọc, một chỗ bắt lỗi. */
  async _queue(req, res, queueKey) {
    try {
      const access = accessOf(req);
      const filter = moderationService.buildFilter(rawFilters(req));
      return ok(res, await moderationService.getQueue(queueKey, access, filter));
    } catch (error) {
      return sendError(res, error);
    }
  }
}

const controller = new ModerationController();

module.exports = {
  // Trang quản trị (Sprint C Phần 3 và 4)
  renderAdminPage: controller.renderAdminPage.bind(controller),
  renderQueuePage: controller.renderQueuePage.bind(controller),
  renderTrashPage: controller.renderTrashPage.bind(controller),
  renderItemPage: controller.renderItemPage.bind(controller),
  // API (Sprint C Phần 2 / 2.5)
  getDashboard: controller.getDashboard.bind(controller),
  getTrash: controller.getTrash.bind(controller),
  getArchived: controller.getArchived.bind(controller),
  getActivity: controller.getActivity.bind(controller),
  getQueue: controller.getQueue.bind(controller),
  getModules: controller.getModules.bind(controller),
  getEvents: controller.getEvents.bind(controller),
  getTimeline: controller.getTimeline.bind(controller),
  describeBulk: controller.describeBulk.bind(controller),
  runBulk: controller.runBulk.bind(controller),
  getContract: controller.getContract.bind(controller)
};
