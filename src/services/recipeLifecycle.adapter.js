'use strict';

const { LifecycleAdapter, LifecycleDecision } = require('./lifecycleAdapter');
const { TEMPLATES } = require('./deleteStrategy');
const recipeRepository = require('../repositories/recipe.repository');
const { LifecycleEvent, Recipe } = require('../models');

/**
 * RECIPE LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.3).
 *
 * Module lớn nhất dự án: tám quan hệ, hai trong số đó KHÔNG có khoá ngoại.
 * Toàn bộ chính sách quan hệ nằm ở đây, không rải sang service hay repository.
 *
 * CHÍNH SÁCH QUAN HỆ (Bước 6) - quyết định riêng cho từng bảng, KHÔNG chép
 * nguyên từ Tips:
 *
 *   Bảng                 Thùng rác   Khôi phục   Xoá vĩnh viễn   Cơ chế
 *   recipe_ingredients   GIỮ         tự về       XOÁ             FK CASCADE
 *   recipe_tags          GIỮ         tự về       XOÁ             FK CASCADE
 *   recipe_categories    GIỮ         tự về       XOÁ             FK CASCADE
 *   recipe_steps         GIỮ         tự về       XOÁ             FK CASCADE
 *   recipe_images        GIỮ         tự về       XOÁ             FK CASCADE
 *   saved_recipes        GIỮ         tự về       XOÁ             FK CASCADE
 *   comments             GIỮ         tự về       XOÁ             DỌN TAY
 *   likes                GIỮ         tự về       XOÁ             DỌN TAY
 *
 * "Tự về" là hệ quả của việc KHÔNG ĐỤNG GÌ lúc vào Thùng rác: chỉ công thức cha
 * bị xoá mềm, nên mọi dòng con vẫn nguyên vẹn và khôi phục là một phép nghịch
 * đảo thật sự, không phải dựng lại gần đúng.
 *
 * Nguyên tắc "không chắc thì GIỮ" (Bước 6) áp dụng trực tiếp cho comments và
 * likes: chúng là nội dung của NGƯỜI KHÁC, nên chỉ biến mất khi công thức thật
 * sự bị xoá vĩnh viễn.
 *
 * CHIẾN LƯỢC: TEMPLATES.SIMPLE nguyên bản - Delete -> Trash -> Restore -> Purge.
 *
 * TRỤC XUẤT BẢN lấy từ `recipes.status`; trục TRUY CẬP (is_premium /
 * required_plan_id) KHÔNG thuộc phạm vi vòng đời và không bị đụng tới.
 */

const PUB = LifecycleEvent.PUBLICATION_STATES;
const STATES = LifecycleEvent.LIFECYCLE_STATES;

const STATUS_TO_PUBLICATION = {
  draft: PUB.DRAFT,
  published: PUB.PUBLISHED
};

class RecipeLifecycleAdapter extends LifecycleAdapter {
  constructor() {
    super('recipe', {
      strategy: TEMPLATES.SIMPLE,
      supportedStates: [
        STATES.ACTIVE, STATES.ARCHIVED, STATES.DELETE_APPROVED, STATES.TRASH, STATES.PURGED
      ]
    });
  }

  async load(id) {
    return recipeRepository.findByIdIncludingDeleted(id);
  }

  // eslint-disable-next-line class-methods-use-this
  readStates(entity) {
    if (!entity) return { publicationState: null, lifecycleState: null };
    return {
      publicationState: STATUS_TO_PUBLICATION[entity.status] || PUB.DRAFT,
      lifecycleState: entity.lifecycle_state || STATES.ACTIVE
    };
  }

  async applyState(entity, patch, context, options = {}) {
    const target = patch.lifecycle_state;
    const update = { lifecycle_state: target };

    if (patch.publication_state) {
      update.status = patch.publication_state === PUB.PUBLISHED
        ? Recipe.STATUS.PUBLISHED
        : Recipe.STATUS.DRAFT;
    }

    if (target === STATES.TRASH) {
      await recipeRepository.saveLifecycleState(entity, update, options);
      // KHÔNG đụng một bảng con nào - xem bảng chính sách ở đầu tệp.
      await recipeRepository.softDelete(entity.id, options);
      return entity;
    }

    if (target === STATES.ACTIVE || target === STATES.ARCHIVED) {
      if (entity.deleted_at) await recipeRepository.restoreRow(entity.id, options);
      update.purge_after = null;
      /**
       * Khôi phục KHÔNG tự xuất bản lại. Công thức quay về đúng trạng thái nó
       * đang mang: bản nháp vẫn là bản nháp, và một bài thu phí vẫn thu phí.
       */
      await recipeRepository.saveLifecycleState(entity, update, options);
      return entity;
    }

    if (target === STATES.PURGED) {
      // Dọn tương tác TRƯỚC, trong cùng giao dịch: chúng không có khoá ngoại nên
      // sẽ không bao giờ được CASCADE dọn hộ.
      await recipeRepository.deleteInteractions(entity.id, options);
      // Sáu bảng con còn lại đi theo CASCADE khi hàng cha biến mất.
      await recipeRepository.hardDelete(entity.id, options);
      return entity;
    }

    await recipeRepository.saveLifecycleState(entity, update, options);
    return entity;
  }

  // ------------------------------------------------------------------
  // Quy tắc nghiệp vụ - CHỈ ở đây
  // ------------------------------------------------------------------

  /**
   * Công thức NỔI BẬT phải được gỡ nhãn trước khi xoá.
   *
   * `is_featured` chỉ admin bật được và bài đang nằm ở chỗ dễ thấy nhất trên
   * trang chủ. Để chủ bài lặng lẽ xoá nó nghĩa là một ô trống xuất hiện ở đó mà
   * không ai chủ ý. Chặn kèm chỉ dẫn, thay vì chỉ nói "không được".
   */
  async beforeDelete(entity, context) {
    if (!entity) return LifecycleDecision.deny('Recipe not found.', 'not_found');

    if (entity.is_featured) {
      return LifecycleDecision.deny(
        'This recipe is currently featured. Remove it from Featured Recipes before deleting it.',
        'featured_recipe'
      );
    }

    /**
     * Số người đã lưu / bình luận / thích đi vào metadata của sự kiện.
     *
     * KHÔNG chặn xoá vì chuyện đó - công thức là của tác giả. Nhưng nhật ký
     * kiểm toán phải ghi lại được điều mà người bấm nút đáng lẽ nên biết, và
     * Epic 2 sẽ đọc chính con số này.
     */
    const counts = await recipeRepository.countInteractions(entity.id);
    context.metadata = {
      ...(context.metadata || {}),
      status: entity.status,
      ownerId: entity.user_id,
      isPremium: !!entity.is_premium,
      interactions: counts
    };
    return LifecycleDecision.allow();
  }

  async beforeArchive(entity) {
    if (!entity) return LifecycleDecision.deny('Recipe not found.', 'not_found');
    return LifecycleDecision.allow();
  }

  async beforeRestore(entity) {
    if (!entity) return LifecycleDecision.deny('Recipe not found.', 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH && entity.lifecycle_state !== STATES.ARCHIVED) {
      return LifecycleDecision.deny('This recipe is not in the Trash.', 'not_in_trash');
    }
    return LifecycleDecision.allow();
  }

  /**
   * Xoá vĩnh viễn chỉ từ Thùng rác.
   *
   * Bản đồ của engine cũng chỉ mở lối trash -> purged, nên đây là lớp thứ hai.
   * Với thao tác KHÔNG HOÀN TÁC ĐƯỢC - và ở đây nó kéo theo bình luận của người
   * khác - hai lớp là xứng đáng.
   */
  async beforePurge(entity, context) {
    if (!entity) return LifecycleDecision.deny('Recipe not found.', 'not_found');
    if (entity.lifecycle_state !== STATES.TRASH) {
      return LifecycleDecision.deny(
        'Move this recipe to the Trash before deleting it permanently.',
        'not_in_trash'
      );
    }

    // Ghi lại thứ SẮP mất đi. Sau khi purge chạy xong thì không còn cách nào
    // biết công thức này từng có bao nhiêu bình luận.
    const counts = await recipeRepository.countInteractions(entity.id);
    context.metadata = { ...(context.metadata || {}), willDelete: counts };
    return LifecycleDecision.allow();
  }
}

module.exports = new RecipeLifecycleAdapter();
