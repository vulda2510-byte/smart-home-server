'use strict';

const hallOfFameRepository = require('../repositories/hallOfFame.repository');
const contestService = require('./contest.service');
const recipeService = require('./recipe.service');
const settingService = require('./setting.service');
const { ContestWinner } = require('../models');

/**
 * ==================================================================
 * HALL OF FAME (Sprint 5 Extension)
 * ==================================================================
 *
 * TẦNG QUẢN LÝ TOÀN CỤC đặt lên trên `contest_winners`. KHÔNG phải hệ thống
 * chấm giải thứ hai.
 *
 *   Contest Judging  (Admin > Contest Detail > Winners)
 *          │   ← nơi DUY NHẤT tạo / đổi / gỡ người thắng
 *          ▼
 *   contest_winners  ← nguồn sự thật duy nhất, không nhân bản đi đâu
 *          │
 *          ▼
 *   Hall of Fame     ← chỉ quản lý việc TRƯNG BÀY của các giải đã có
 *
 * ------------------------------------------------------------------
 * ĐƯỢC PHÉP / KHÔNG ĐƯỢC PHÉP
 * ------------------------------------------------------------------
 *   Được: View, Edit (prize / mô tả / câu chuyện / ảnh / thứ tự / nổi bật /
 *         công khai), Hide, Publish, Feature, Unfeature, Revoke, Restore.
 *   KHÔNG: tạo người thắng mới, đổi cuộc thi, đổi bài dự thi, đổi người thắng,
 *         đổi hạng, và KHÔNG xoá cứng.
 *
 * Đổi hạng / đổi người thắng vẫn phải làm ở Contest Detail > Winner Panel -
 * service này thậm chí không có hàm nào ghi được các cột đó (xem
 * ContestWinner.HALL_OF_FAME_EDITABLE).
 *
 * ------------------------------------------------------------------
 * QUYỀN & THÔNG BÁO
 * ------------------------------------------------------------------
 * Quyền: dùng lại contestService.assertIsAdmin - không dựng tầng quyền mới.
 * Thông báo: dùng lại announcement.service của Sprint 6 và CHỈ phát Activity
 * Notification (notifyHallOfFame). KHÔNG tự sinh Announcement công khai.
 *
 * Mọi hành động đều đi qua đúng một hàm applyAction() - đó cũng là chỗ Audit
 * Log Epic sau này chỉ cần cắm thêm một dòng ghi nhật ký.
 */

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

class HallOfFameService {
  // ==================================================================
  // 1. QUYỀN
  // ==================================================================

  /** Dùng chung resolver của Recipe / Tip / Contest - không có nhánh riêng. */
  async resolveViewerAccess(dbUser) {
    return recipeService.resolveViewerAccess(dbUser);
  }

  /** Uỷ quyền hoàn toàn cho contestService - một quy tắc, một chỗ định nghĩa. */
  assertIsAdmin(access) {
    return contestService.assertIsAdmin(access);
  }

  get statusOptions() {
    return Object.values(ContestWinner.STATUS);
  }

  get visibilityOptions() {
    return ['public', 'hidden', 'revoked'];
  }

  get sortOptions() {
    return ['showcase', 'newest', 'oldest', 'rank'];
  }

  /** Hạng giải và nhãn lấy thẳng từ contestService - không định nghĩa lại. */
  get rankOptions() {
    return contestService.winnerRanks;
  }

  rankLabel(rank) {
    return contestService.rankLabel(rank);
  }

  // ==================================================================
  // 2. TRÌNH BÀY
  // ==================================================================

  /**
   * Một dòng Hall of Fame.
   *
   * Dựng trên presentWinner() của contestService (đã có avatar / displayName)
   * rồi bổ sung đúng các trường trưng bày - nhờ vậy hình dạng "người thắng"
   * ở Contest Detail, Contest Center và Hall of Fame luôn khớp nhau.
   */
  present(winner) {
    const plain = typeof winner.toJSON === 'function' ? winner.toJSON() : winner;
    const base = contestService.presentWinner(winner);

    return {
      ...base,
      status: plain.status,
      isRevoked: plain.status === ContestWinner.STATUS.REVOKED,
      isPublic: !!plain.is_public,
      isFeatured: !!plain.is_featured,
      displayOrder: Number(plain.display_order) || 0,
      awardDescription: plain.award_description || null,
      story: plain.story || null,
      // Ảnh trưng bày riêng; chưa đặt thì rơi về ảnh bài dự thi.
      displayImage: plain.display_image
        || (plain.submission ? plain.submission.image_url : null),
      revokeReason: plain.revoke_reason || null,
      revokedAt: plain.revoked_at || null,
      revokedBy: plain.revoker ? plain.revoker.username : null,
      // Nhãn gọn cho cột "Status" của bảng quản trị.
      visibility: plain.status === ContestWinner.STATUS.REVOKED
        ? 'revoked'
        : (plain.is_public ? 'public' : 'hidden')
    };
  }

  // ==================================================================
  // 3. ĐỌC
  // ==================================================================

  /** Trang quản trị: thấy mọi thứ, kể cả bản ẩn và bản đã thu hồi. */
  async findAllForAdmin(filters = {}, access) {
    this.assertIsAdmin(access);

    const hallOfFameSettings = await settingService.getHallOfFameSettings();
    const result = await hallOfFameRepository.findAll(
      { ...filters, limit: filters.limit || hallOfFameSettings.defaultPageSize },
      { allowVisibilityFilter: true }
    );
    return {
      count: result.count,
      rows: result.rows.map(row => this.present(row))
    };
  }

  /**
   * Trang công khai /contests/winners.
   *
   * Phạm vi bị ÉP CỨNG ở đây (active + công khai) và người gọi không có cách
   * nào nới ra bằng query string - cùng nguyên tắc fail-closed mà buildScope()
   * của Contest đang dùng.
   */
  async findAllForPublic(filters = {}) {
    const hallOfFameSettings = await settingService.getHallOfFameSettings();
    const result = await hallOfFameRepository.findAll(
      { ...filters, limit: filters.limit || hallOfFameSettings.defaultPageSize },
      { status: ContestWinner.STATUS.ACTIVE, isPublic: true }
    );
    return {
      count: result.count,
      rows: result.rows.map(row => this.present(row))
    };
  }

  async getByIdForAdmin(id, access) {
    this.assertIsAdmin(access);
    const winner = await hallOfFameRepository.findById(id);
    if (!winner) throw httpError('Hall of Fame entry not found.', 404);
    return this.present(winner);
  }

  async getSummary(access) {
    this.assertIsAdmin(access);
    return hallOfFameRepository.summarize();
  }

  async getFilterOptions(access) {
    this.assertIsAdmin(access);
    return {
      ...(await this.getPublicFilterOptions()),
      visibility: this.visibilityOptions,
      sorts: this.sortOptions
    };
  }

  /**
   * Lựa chọn lọc cho TRANG CÔNG KHAI.
   *
   * Không có `visibility` ở đây - khách không được chọn xem bản ẩn hay bản đã
   * thu hồi, và cũng không có gì để chọn vì service đã ép cứng phạm vi.
   * Danh sách năm sinh từ dữ liệu thật thay vì ghi cứng trong view.
   */
  async getPublicFilterOptions() {
    const [years, categories] = await Promise.all([
      hallOfFameRepository.findAwardYears(),
      contestService.getCategories()
    ]);
    return {
      years,
      categories,
      ranks: this.rankOptions,
      rankLabels: this.rankOptions.map(r => ({ rank: r, label: this.rankLabel(r) }))
    };
  }

  // ==================================================================
  // 4. GHI
  // ==================================================================

  /**
   * ĐIỂM VÀO DUY NHẤT của mọi thay đổi.
   *
   * Gom một chỗ để: (1) quyền chỉ kiểm tra một lần, (2) thông báo chỉ phát một
   * kiểu, (3) Audit Log Epic sau này chỉ cần chèn thêm đúng ở đây thay vì rải
   * khắp tám hàm.
   *
   * `emailChannel` chỉ có thể tới từ admin (assertIsAdmin ngay dòng đầu), nên
   * quy tắc "chỉ Admin được gửi email" tự đúng mà không cần kiểm tra lại.
   */
  async applyAction(id, access, { patch, notifyAction, reason = null, sendEmail = false }) {
    this.assertIsAdmin(access);

    const existing = await hallOfFameRepository.findById(id);
    if (!existing) throw httpError('Hall of Fame entry not found.', 404);

    const updated = await hallOfFameRepository.update(id, patch);

    if (notifyAction) {
      // Dùng lại announcement.service (Sprint 6). CHỈ Activity Notification -
      // không tự sinh Announcement công khai (đề bài cấm).
      const announcementService = require('./announcement.service');
      await announcementService.notifyHallOfFame({
        action: notifyAction,
        userId: updated.user_id,
        winnerId: updated.id,
        contestTitle: updated.contest ? updated.contest.title : 'a contest',
        rankLabel: this.rankLabel(updated.rank),
        reason,
        channel: sendEmail ? 'website_email' : 'website'
      });
    }

    return this.present(updated);
  }

  /**
   * Sửa nội dung trưng bày.
   *
   * CHỈ nhận các cột trong ContestWinner.HALL_OF_FAME_EDITABLE. Gửi kèm
   * contest_id / user_id / rank / submission_id đều bị BỎ QUA - đây là chốt
   * chặn server-side cho quy tắc "Admin may NOT edit contest / submission /
   * winner user / rank".
   */
  async update(id, data = {}, access, { sendEmail = false } = {}) {
    this.assertIsAdmin(access);

    const existing = await hallOfFameRepository.findById(id);
    if (!existing) throw httpError('Hall of Fame entry not found.', 404);

    const patch = {};
    const text = (v, max) => {
      const s = String(v ?? '').trim();
      return s === '' ? null : s.slice(0, max);
    };

    if (data.prize !== undefined) patch.prize = text(data.prize, 255);
    if (data.award_description !== undefined) patch.award_description = text(data.award_description, 20000);
    if (data.story !== undefined) patch.story = text(data.story, 20000);
    if (data.display_image !== undefined) patch.display_image = text(data.display_image, 500);
    if (data.display_order !== undefined) {
      const n = parseInt(data.display_order, 10);
      patch.display_order = Number.isFinite(n) ? n : 0;
    }
    if (data.is_featured !== undefined) {
      patch.is_featured = data.is_featured === true || data.is_featured === 'true';
    }
    if (data.is_public !== undefined) {
      patch.is_public = data.is_public === true || data.is_public === 'true';
    }

    if (Object.keys(patch).length === 0) throw httpError('Nothing to update.', 400);

    // Đổi riêng giải thưởng thì báo đúng "Prize Updated" - đề bài phân biệt
    // hai lời nhắn này.
    const onlyPrize = Object.keys(patch).length === 1 && patch.prize !== undefined;

    return this.applyAction(id, access, {
      patch,
      notifyAction: onlyPrize ? 'prize_updated' : 'updated',
      sendEmail
    });
  }

  /** Ẩn khỏi trang công khai (bản ghi vẫn còn nguyên). */
  async hide(id, access, { sendEmail = false } = {}) {
    return this.applyAction(id, access, {
      patch: { is_public: false }, notifyAction: 'hidden', sendEmail
    });
  }

  /** Cho hiện lại trên trang công khai. */
  async publish(id, access, { sendEmail = false } = {}) {
    this.assertIsAdmin(access);
    const existing = await hallOfFameRepository.findById(id);
    if (!existing) throw httpError('Hall of Fame entry not found.', 404);

    // Giải đã thu hồi phải được Restore trước - Publish không được lặng lẽ
    // đảo ngược một quyết định thu hồi.
    if (existing.status === ContestWinner.STATUS.REVOKED) {
      throw httpError('This award is revoked. Restore it before publishing.', 409);
    }

    return this.applyAction(id, access, {
      patch: { is_public: true }, notifyAction: 'published', sendEmail
    });
  }

  async feature(id, access, { sendEmail = false } = {}) {
    return this.applyAction(id, access, {
      patch: { is_featured: true }, notifyAction: 'featured', sendEmail
    });
  }

  async unfeature(id, access, { sendEmail = false } = {}) {
    return this.applyAction(id, access, {
      patch: { is_featured: false }, notifyAction: 'unfeatured', sendEmail
    });
  }

  /**
   * THU HỒI - xoá mềm theo nghiệp vụ.
   *
   * Bản ghi KHÔNG bị xoá: cuộc thi giữ nguyên lịch sử và trang chi tiết sẽ
   * hiện "Winner revoked". Hall of Fame thì ẩn hẳn (bộ lọc công khai đòi
   * status = active).
   */
  async revoke(id, reason, access, { sendEmail = false } = {}) {
    this.assertIsAdmin(access);
    const existing = await hallOfFameRepository.findById(id);
    if (!existing) throw httpError('Hall of Fame entry not found.', 404);

    if (existing.status === ContestWinner.STATUS.REVOKED) {
      throw httpError('This award has already been revoked.', 409);
    }

    const cleanReason = String(reason ?? '').trim().slice(0, 20000) || null;

    return this.applyAction(id, access, {
      patch: {
        status: ContestWinner.STATUS.REVOKED,
        is_featured: false, // đã thu hồi thì không thể còn nổi bật
        revoke_reason: cleanReason,
        revoked_at: new Date(),
        revoked_by: access.userId
      },
      notifyAction: 'revoked',
      reason: cleanReason,
      sendEmail
    });
  }

  /** Khôi phục một giải đã thu hồi. */
  async restore(id, access, { sendEmail = false } = {}) {
    this.assertIsAdmin(access);
    const existing = await hallOfFameRepository.findById(id);
    if (!existing) throw httpError('Hall of Fame entry not found.', 404);

    if (existing.status !== ContestWinner.STATUS.REVOKED) {
      throw httpError('This award is not revoked.', 409);
    }

    return this.applyAction(id, access, {
      patch: {
        status: ContestWinner.STATUS.ACTIVE,
        revoke_reason: null,
        revoked_at: null,
        revoked_by: null
      },
      notifyAction: 'restored',
      sendEmail
    });
  }
}

module.exports = new HallOfFameService();
