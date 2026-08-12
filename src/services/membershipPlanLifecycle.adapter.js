'use strict';

const { LifecycleAdapter, LifecycleDecision } = require('./lifecycleAdapter');
const { TEMPLATES } = require('./deleteStrategy');
const { LifecyclePermission } = require('./lifecycleContext');
const membershipPlanRepository = require('../repositories/membershipPlan.repository');
const { LifecycleEvent } = require('../models');

/**
 * MEMBERSHIP PLAN LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.6).
 *
 * Đây là module CUỐI CÙNG lên nền tảng, và cũng là module có luật nghiêm ngặt
 * nhất - vì gói thành viên đứng dưới cùng của chuỗi thanh toán.
 *
 * ============================================================
 * VÒNG ĐỜI CHỈ CÓ HAI TRẠNG THÁI: active <-> archived
 * ============================================================
 *
 * KHÔNG có 'trash', KHÔNG có 'purged'. Đề bài Phần 3.6 nói rõ
 * "Plan Archived != Lifecycle Trash", và cơ sở dữ liệu nói y hệt:
 *
 *   user_subscriptions.plan_id -> ON DELETE RESTRICT
 *       MySQL từ chối xoá cứng một gói còn bất kỳ thuê bao nào - kể cả thuê
 *       bao đã huỷ hay đã hết hạn, vì đó là lịch sử thanh toán.
 *   recipes.required_plan_id -> ON DELETE SET NULL
 *       Nếu lách được ràng buộc trên, mọi công thức thu phí của gói đó sẽ âm
 *       thầm trở thành miễn phí. Không có cảnh báo, không có cách nào biết.
 *
 * Vì vậy beforePurge từ chối tuyệt đối, và bản đồ chuyển trạng thái của engine
 * cũng không mở lối archived -> purged. Hai lớp, cùng một kết luận.
 *
 * ============================================================
 * BA QUY TẮC NGHIỆP VỤ - CHUYỂN NGUYÊN VĂN
 * ============================================================
 * Ba điều kiện dưới đây đã chạy trong membershipPlan.service.archivePlan từ
 * Sprint 10 và là loại quy tắc BẢO VỆ TRẠNG THÁI THANH TOÁN. Chúng được dời
 * sang đây NGUYÊN VĂN - cùng điều kiện, cùng câu chữ, cùng mã 409 - đúng như
 * Sprint A đã khuyến nghị ("relocation, not reimplementation"). Không thêm,
 * không bớt, không diễn đạt lại.
 */

const STATES = LifecycleEvent.LIFECYCLE_STATES;

class MembershipPlanLifecycleAdapter extends LifecycleAdapter {
  constructor() {
    super('membership_plan', {
      strategy: TEMPLATES.SIMPLE,
      // Cố ý KHÔNG liệt kê TRASH và PURGED: gói không đi tới đó.
      supportedStates: [STATES.ACTIVE, STATES.ARCHIVED]
    });
  }

  /** findByIdForAdmin đã đọc cả gói đã lưu trữ (paranoid: false). */
  async load(id) {
    return membershipPlanRepository.findByIdForAdmin(id);
  }

  /**
   * Membership KHÔNG có quy trình xuất bản, nên trục "publication" ở đây chỉ
   * phản ánh mức HIỂN THỊ của gói trên trang bán hàng để nhật ký đọc được.
   * Cột `visibility` thật không bị đụng tới.
   */
  // eslint-disable-next-line class-methods-use-this
  readStates(entity) {
    if (!entity) return { publicationState: null, lifecycleState: null };
    const PUB = LifecycleEvent.PUBLICATION_STATES;
    const map = { published: PUB.PUBLISHED, hidden: PUB.HIDDEN, internal: PUB.DRAFT };
    return {
      publicationState: map[entity.visibility] || PUB.DRAFT,
      lifecycleState: entity.lifecycle_state
        || (entity.deleted_at ? STATES.ARCHIVED : STATES.ACTIVE)
    };
  }

  /** Chỉ quản trị viên - đúng như assertIsAdmin đang canh mọi lối ghi của gói. */
  // eslint-disable-next-line class-methods-use-this
  permissionFor(access) {
    const admin = !!(access && access.isAdmin);
    return new LifecyclePermission({
      actorId: (access && access.userId) || null,
      actorRole: admin
        ? LifecycleEvent.ACTOR_ROLES.ADMIN
        : (access && access.isAuthenticated ? LifecycleEvent.ACTOR_ROLES.OWNER : null),
      allowed: admin,
      reason: admin ? null : 'Administrator access is required.'
    });
  }

  /**
   * Lưu trữ = XOÁ MỀM, khôi phục = BỎ XOÁ MỀM.
   *
   * Đúng cơ chế đang chạy hôm nay (repository.archivePlan gọi destroy). Không
   * đổi cách lưu trữ, chỉ thêm trục trạng thái và nhật ký bên cạnh.
   */
  async applyState(entity, patch, context, options = {}) {
    const target = patch.lifecycle_state;

    if (target === STATES.ARCHIVED) {
      await membershipPlanRepository.saveLifecycleState(
        entity, { lifecycle_state: STATES.ARCHIVED }, options
      );
      await membershipPlanRepository.archivePlan(entity.id, options.transaction);
      return entity;
    }

    if (target === STATES.ACTIVE) {
      await membershipPlanRepository.restorePlan(entity.id, options.transaction);
      await membershipPlanRepository.saveLifecycleState(
        entity, { lifecycle_state: STATES.ACTIVE, purge_after: null }, options
      );
      return entity;
    }

    await membershipPlanRepository.saveLifecycleState(
      entity, { lifecycle_state: target }, options
    );
    return entity;
  }

  // ------------------------------------------------------------------
  // Quy tắc nghiệp vụ
  // ------------------------------------------------------------------

  /**
   * Ba điều kiện chặn lưu trữ - chuyển nguyên văn từ service.
   *
   * Thứ tự cũng giữ nguyên: đã lưu trữ rồi -> còn người dùng -> gói miễn phí
   * mặc định -> gói trả phí cuối cùng. Đổi thứ tự sẽ đổi thông báo mà admin
   * nhận được trong những trường hợp thoả nhiều điều kiện cùng lúc.
   */
  /**
   * ĐIỀU KIỆN TRẠNG THÁI - phải được hỏi TRƯỚC khi gọi engine.
   *
   * Vì sao tách riêng khỏi beforeArchive/beforeRestore: bản đồ chuyển trạng
   * thái của engine tự chặn "đi tới đúng trạng thái đang đứng" và trả về câu
   * chung "This item is already in that state." Câu đó SẼ CHE MẤT hai thông báo
   * mà quản trị viên vốn nhận được từ Sprint 10 ("This plan is already
   * archived." / "This plan is not archived."), tức là đổi hành vi - đúng thứ
   * Phần 3.6 cấm.
   *
   * Nên hai điều kiện này được hỏi trước, còn ba quy tắc thuê bao / gói miễn
   * phí / gói trả phí cuối cùng vẫn nằm ở beforeArchive và do engine gọi. Mỗi
   * điều kiện chạy đúng một lần, và mọi câu chữ vẫn chỉ có một nguồn: tệp này.
   */
  // eslint-disable-next-line class-methods-use-this
  precondition(entity, targetState) {
    if (!entity) return LifecycleDecision.deny('Membership plan not found.', 'not_found');

    if (targetState === STATES.ARCHIVED && entity.deleted_at) {
      return LifecycleDecision.deny('This plan is already archived.', 'already_archived');
    }
    if (targetState === STATES.ACTIVE && !entity.deleted_at) {
      return LifecycleDecision.deny('This plan is not archived.', 'not_archived');
    }
    return LifecycleDecision.allow();
  }

  async beforeArchive(entity, context) {
    if (!entity) return LifecycleDecision.deny('Membership plan not found.', 'not_found');

    // 1. Còn người đang dùng gói -> không được rút gói khỏi dưới chân họ.
    const active = await membershipPlanRepository.countActiveSubscribers(entity.id);
    if (active > 0) {
      return LifecycleDecision.deny(
        `Cannot archive "${entity.name}" — ${active} member(s) still hold this plan. `
        + 'Move them to another plan first.',
        'active_subscribers'
      );
    }

    // 2. Gói miễn phí là nơi thành viên hết hạn rơi về -> không được biến mất.
    if (Number(entity.price) === 0) {
      return LifecycleDecision.deny(
        `"${entity.name}" is the free default plan that expired members fall back to. `
        + 'It cannot be archived.',
        'free_default_plan'
      );
    }

    // 3. Không được lưu trữ gói TRẢ PHÍ cuối cùng - website sẽ không còn gì để bán.
    const live = await membershipPlanRepository.findAllForAdmin({});
    const paidLive = live.filter(p => Number(p.price) > 0 && p.id !== entity.id);
    if (paidLive.length === 0) {
      return LifecycleDecision.deny('Cannot archive the only remaining paid plan.', 'last_paid_plan');
    }

    context.metadata = {
      ...(context.metadata || {}),
      planName: entity.name,
      price: entity.price,
      visibility: entity.visibility,
      activeSubscribers: active
    };
    return LifecycleDecision.allow();
  }

  /**
   * Khôi phục không có quy tắc nghiệp vụ nào ngoài điều kiện trạng thái, và
   * điều kiện đó đã được hỏi ở precondition() trước khi engine chạy.
   */
  async beforeRestore(entity) {
    if (!entity) return LifecycleDecision.deny('Membership plan not found.', 'not_found');
    return LifecycleDecision.allow();
  }

  /**
   * Xoá vĩnh viễn: TỪ CHỐI TUYỆT ĐỐI - không có nhánh nào trả về allow().
   * Xem chú thích đầu tệp; lý do nằm ở hai khoá ngoại, không phải ở sở thích.
   */
  // eslint-disable-next-line class-methods-use-this
  async beforePurge() {
    return LifecycleDecision.deny(
      'Membership plans are never deleted permanently. Subscriptions and paid '
      + 'recipes reference them, so a plan can only be archived.',
      'plan_never_purged'
    );
  }
}

module.exports = new MembershipPlanLifecycleAdapter();
