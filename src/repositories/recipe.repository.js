'use strict';
const { Op } = require('sequelize');
const {
  sequelize, Recipe, Category, User, Tag, Ingredient, RecipeStep, RecipeImage,
  RecipeIngredient, RecipeTag, RecipeCategory, SavedRecipe,
  // Tương tác ĐA HÌNH (target_type='recipe'): không có khoá ngoại nên CASCADE
  // không dọn hộ - xem deleteInteractions().
  Comment, Like
} = require('../models');

// Đếm số lượt like của một recipe ngay trong SQL để phục vụ sort=popular.
// Dùng literal vì likes là quan hệ polymorphic (target_type) nên không thể
// khai báo association có ràng buộc như các bảng khác.
const POPULARITY_LITERAL = sequelize.literal(
  '(SELECT COUNT(*) FROM `likes` WHERE `likes`.`target_id` = `Recipe`.`id` AND `likes`.`target_type` = \'recipe\')'
);

class RecipeRepository {
  constructor() {
    // Include đầy đủ cho trang chi tiết: nguyên liệu, các bước, ảnh, tag.
    this.detailIncludes = [
      {
        model: Category,
        as: 'categories',
        through: { attributes: [] }
      },
      {
        model: User,
        as: 'author',
        attributes: ['id', 'username', 'email']
      },
      {
        model: Ingredient,
        as: 'ingredients',
        through: { attributes: ['quantity', 'unit', 'note'] }
      },
      {
        model: RecipeStep,
        as: 'steps'
      },
      {
        model: Tag,
        as: 'tags',
        through: { attributes: [] }
      },
      {
        model: RecipeImage,
        as: 'images'
      }
    ];
  }

  create(data, transaction = null) {
    return Recipe.create(data, { transaction });
  }

  // Mọi thao tác ghi lồng nhau (recipe + nguyên liệu + bước + ảnh + tag +
  // danh mục) phải chạy trong cùng một transaction để không bao giờ tồn tại
  // recipe đã lưu một nửa.
  async runInTransaction(handler) {
    return sequelize.transaction(handler);
  }

  async findById(id) {
    return Recipe.findOne({
      where: { id },
      include: this.detailIncludes,
      order: [[{ model: RecipeStep, as: 'steps' }, 'step_number', 'ASC']]
    });
  }

  async findBySlug(slug) {
    return Recipe.findOne({
      where: { slug },
      include: this.detailIncludes,
      order: [[{ model: RecipeStep, as: 'steps' }, 'step_number', 'ASC']]
    });
  }

  // Kiểm tra slug trùng mà không kéo theo toàn bộ include (dùng khi create/update).
  /**
   * Tra id theo slug - ĐỌC CẢ dòng đã xoá mềm (paranoid: false).
   *
   * `uq_recipes_slug` là khoá DUY NHẤT ở tầng cơ sở dữ liệu, và khoá duy nhất
   * KHÔNG quan tâm tới paranoid: một công thức trong Thùng rác vẫn chiếm chỗ
   * slug của nó. Nếu ở đây lọc theo paranoid mặc định thì buildUniqueSlug sẽ
   * tưởng slug còn trống, trả về đúng chuỗi đó, rồi lệnh INSERT chết vì trùng
   * khoá - lỗi hiện ra ở tận bước ghi và không nói gì về nguyên nhân.
   *
   * Đọc cả dòng đã xoá cũng là điều kiện để KHÔI PHỤC luôn thành công: slug của
   * một bài trong Thùng rác không bao giờ bị bài mới chiếm mất.
   * (Cùng lý do ruleRepository.maxDisplayOrder dùng paranoid: false.)
   */
  async findIdBySlug(slug) {
    return Recipe.findOne({
      where: { slug },
      attributes: ['id', 'slug'],
      paranoid: false
    });
  }

  /**
   * Công thức của một tác giả (kể cả bản nháp) - dùng cho Profile > My Recipes.
   * Cùng chữ ký với tipRepository.findByUser và contestRepository.findByAuthor.
   */
  async findByUser(userId) {
    return Recipe.findAll({
      where: { user_id: userId },
      include: [
        { model: Category, as: 'categories', through: { attributes: [] } },
        { model: User, as: 'author', attributes: ['id', 'username', 'email'] }
      ],
      order: [['created_at', 'DESC']]
    });
  }

  /**
   * Công thức đã lưu của một người dùng.
   *
   * INNER JOIN qua bảng saved_recipes: công thức đã bị xoá mềm sẽ tự động biến
   * mất khỏi kết quả, nên danh sách và số đếm không thể lệch nhau (trước đây
   * bộ đếm đọc thẳng saved_recipes còn danh sách thì lọc bỏ bản ghi rỗng).
   */
  async findSavedByUser(userId) {
    return Recipe.findAll({
      include: [
        { model: Category, as: 'categories', through: { attributes: [] } },
        { model: User, as: 'author', attributes: ['id', 'username', 'email'] },
        {
          model: SavedRecipe,
          as: 'savedBy',
          attributes: [],
          required: true,
          where: { user_id: userId }
        }
      ],
      order: [[{ model: SavedRecipe, as: 'savedBy' }, 'created_at', 'DESC']]
    });
  }

  async findAllCategories() {
    return Category.findAll({
      attributes: ['id', 'name', 'slug'],
      order: [['display_order', 'ASC'], ['name', 'ASC']]
    });
  }

  /**
   * Danh sách recipe có phân trang.
   *
   * `scope` do service dựng sẵn từ quyền của người xem và KHÔNG nhận trực tiếp
   * từ query string - nhờ vậy khách không thể tự nới quyền bằng cách thêm
   * ?status=draft hay ?is_premium=true trên URL.
   */
  async findAll(filters = {}, scope = {}) {
    const {
      page = 1,
      limit = 6,
      search = '',
      category = '',
      difficulty = '',
      sort = 'newest'
    } = filters;

    const whereCondition = {};

    // 1. Phạm vi bắt buộc do service quyết định (không lấy từ client).
    if (scope.status) whereCondition.status = scope.status;
    if (scope.isPremium !== undefined) whereCondition.is_premium = scope.isPremium;
    if (scope.userId) whereCondition.user_id = scope.userId;
    if (scope.requiredPlanId !== undefined) whereCondition.required_plan_id = scope.requiredPlanId;

    /**
     * Tác giả phải nhìn thấy BẢN NHÁP CỦA CHÍNH MÌNH ngay trong danh sách công
     * khai, nếu không họ không có đường nào tìm lại bài chưa xuất bản.
     * Điều kiện: đã xuất bản HOẶC do chính mình viết.
     *
     * Giống hệt scope.publishedOrOwnedBy của contest.repository - Contests là
     * bản triển khai tham chiếu cho luồng nháp/xuất bản.
     */
    if (scope.publishedOrOwnedBy) {
      whereCondition[Op.and] = [
        ...(whereCondition[Op.and] || []),
        {
          [Op.or]: [
            { status: Recipe.STATUS.PUBLISHED },
            { user_id: scope.publishedOrOwnedBy }
          ]
        }
      ];
    }

    // Chốt chặn CẤP BẬC GÓI ngay trong SQL: chỉ lấy bài không yêu cầu gói,
    // hoặc bài thuộc gói mà người xem đủ quyền. Lọc ở tầng DB nên phân trang và
    // tổng số đếm luôn khớp với những gì người dùng thực sự được xem.
    if (scope.allowedPlanIds !== undefined) {
      // Bài thực sự miễn phí = chưa gán gói VÀ không bật cờ thu phí.
      // (fail-closed: is_premium = 1 mà required_plan_id NULL vẫn bị coi là thu phí)
      const tierOr = [
        { required_plan_id: null, is_premium: false },
        { required_plan_id: scope.allowedPlanIds }
      ];

      // Người xem đủ tiền mua gói rẻ nhất thì mới thấy nhóm dữ liệu cũ nói trên.
      if (scope.allowLegacyPremium) {
        tierOr.push({ required_plan_id: null, is_premium: true });
      }

      /**
       * Bài CỦA CHÍNH MÌNH không bao giờ bị bộ lọc cấp gói loại ra.
       * applyDetailPolicy() đã cho chủ bài đi qua vòng kiểm tra cấp gói
       * (`&& !isOwner`), nên nếu danh sách không làm điều tương tự thì một tác
       * giả Premium sở hữu bài cấp VIP sẽ mở được trang chi tiết nhưng KHÔNG
       * tìm thấy bài đó trong danh sách - hai tầng nói hai điều khác nhau.
       */
      if (scope.ownerBypassTier) {
        tierOr.push({ user_id: scope.ownerBypassTier });
      }

      whereCondition[Op.and] = [
        ...(whereCondition[Op.and] || []),
        { [Op.or]: tierOr }
      ];
    }

    // 2. Bộ lọc do người dùng chọn - chỉ thu hẹp thêm kết quả.
    if (difficulty) whereCondition.difficulty = difficulty;

    // Tìm kiếm mở rộng: tiêu đề, mô tả, NGUYÊN LIỆU, TAG và TÁC GIẢ.
    //
    // Dùng subquery IN thay vì JOIN thêm vào truy vấn chính: JOIN sẽ nhân bản
    // dòng và làm hỏng cả count lẫn limit/offset của phân trang hiện có.
    // sequelize.escape() lo phần chống SQL injection cho chuỗi người dùng nhập.
    if (search) {
      const like = sequelize.escape(`%${search}%`);
      whereCondition[Op.or] = [
        { title: { [Op.like]: `%${search}%` } },
        { description: { [Op.like]: `%${search}%` } },
        sequelize.literal(
          '`Recipe`.`id` IN (SELECT ri.recipe_id FROM recipe_ingredients ri ' +
          'INNER JOIN ingredients ing ON ing.id = ri.ingredient_id ' +
          `WHERE ing.deleted_at IS NULL AND ing.name LIKE ${like})`
        ),
        sequelize.literal(
          '`Recipe`.`id` IN (SELECT rt.recipe_id FROM recipe_tags rt ' +
          'INNER JOIN tags tg ON tg.id = rt.tag_id ' +
          `WHERE tg.deleted_at IS NULL AND tg.name LIKE ${like})`
        ),
        sequelize.literal(
          '`Recipe`.`user_id` IN (SELECT u.id FROM users u ' +
          'LEFT JOIN user_profiles up ON up.user_id = u.id ' +
          `WHERE u.deleted_at IS NULL AND (u.username LIKE ${like} ` +
          `OR up.first_name LIKE ${like} OR up.last_name LIKE ${like}))`
        )
      ];
    }

    // 3. Phân trang.
    const parsedLimit = parseInt(limit, 10);
    const parsedPage = parseInt(page, 10);
    const offset = (parsedPage - 1) * parsedLimit;

    // 4. Sắp xếp.
    let orderClause;
    switch (sort) {
      case 'oldest':
        orderClause = [['created_at', 'ASC']];
        break;
      case 'popular':
        // Nhiều like nhất trước, cùng số like thì bài mới hơn đứng trên.
        orderClause = [[POPULARITY_LITERAL, 'DESC'], ['created_at', 'DESC']];
        break;
      case 'newest':
      default:
        orderClause = [['created_at', 'DESC']];
        break;
    }

    // 5. Lọc theo danh mục (slug lấy từ bảng categories).
    const categoryInclude = {
      model: Category,
      as: 'categories',
      through: { attributes: [] }
    };
    if (category) {
      categoryInclude.where = { slug: category };
    }

    return Recipe.findAndCountAll({
      where: whereCondition,
      limit: parsedLimit,
      offset,
      order: orderClause,
      include: [
        categoryInclude,
        {
          model: User,
          as: 'author',
          attributes: ['id', 'username', 'email']
        }
      ],
      distinct: true // Bắt buộc khi dùng limit/offset kèm include N-N
    });
  }

  async update(id, data, transaction = null) {
    await Recipe.update(data, { where: { id }, transaction });
    return transaction ? null : this.findById(id);
  }

  // Xoá recipe luôn đi qua deleteWithChildren() ở cuối file để không bao giờ
  // bỏ sót dữ liệu con -> không còn hàm delete() "trần" nữa.

  // ==================================================================
  // GHI DỮ LIỆU CON
  //
  // Tất cả đều theo kiểu "replace": xoá sạch bản ghi cũ của recipe rồi ghi lại
  // theo đúng danh sách client gửi lên. Đơn giản, không cần diff, và không bao
  // giờ để lại dòng mồ côi.
  //
  // LƯU Ý: recipe_steps và recipe_images là bảng paranoid nhưng lại có UNIQUE
  // (recipe_id, step_number) / (recipe_id, display_order). Nếu chỉ soft-delete
  // thì dòng cũ vẫn nằm trong bảng và lần ghi sau sẽ đụng UNIQUE -> bắt buộc
  // phải xoá cứng bằng force: true.
  // ==================================================================

  async replaceSteps(recipeId, steps, transaction) {
    await RecipeStep.destroy({ where: { recipe_id: recipeId }, force: true, transaction });
    if (!steps || steps.length === 0) return [];

    return RecipeStep.bulkCreate(
      steps.map((step, index) => ({
        recipe_id: recipeId,
        step_number: index + 1, // đánh số lại theo thứ tự gửi lên
        title: step.title || null,
        instruction: step.instruction,
        image_url: step.image_url || null
      })),
      { transaction }
    );
  }

  async replaceImages(recipeId, images, transaction) {
    await RecipeImage.destroy({ where: { recipe_id: recipeId }, force: true, transaction });
    if (!images || images.length === 0) return [];

    return RecipeImage.bulkCreate(
      images.map((image, index) => ({
        recipe_id: recipeId,
        image_url: image.image_url,
        alt_text: image.alt_text || null,
        display_order: index + 1
      })),
      { transaction }
    );
  }

  /**
   * `ingredients` và `tags` là danh mục dùng chung toàn site (UNIQUE name+slug),
   * nên ở đây tra theo slug rồi tái sử dụng bản ghi có sẵn thay vì tạo trùng.
   *
   * paranoid: false là bắt buộc: bản ghi đã soft-delete vẫn chiếm chỗ trong
   * ràng buộc UNIQUE, nên phải tìm thấy và phục hồi nó thay vì insert mới.
   */
  async findOrCreateCatalogRow(model, { name, slug }, transaction) {
    const existing = await model.findOne({
      where: { slug },
      paranoid: false,
      transaction
    });

    if (existing) {
      if (existing.deleted_at) await existing.restore({ transaction });
      return existing;
    }

    return model.create({ name, slug }, { transaction });
  }

  async replaceIngredients(recipeId, ingredients, transaction) {
    await RecipeIngredient.destroy({ where: { recipe_id: recipeId }, transaction });
    if (!ingredients || ingredients.length === 0) return [];

    const rows = [];
    for (const item of ingredients) {
      const ingredient = await this.findOrCreateCatalogRow(
        Ingredient,
        { name: item.name, slug: item.slug },
        transaction
      );
      rows.push({
        recipe_id: recipeId,
        ingredient_id: ingredient.id,
        quantity: item.quantity,
        unit: item.unit,
        note: item.note || null
      });
    }

    return RecipeIngredient.bulkCreate(rows, { transaction });
  }

  async replaceTags(recipeId, tags, transaction) {
    await RecipeTag.destroy({ where: { recipe_id: recipeId }, transaction });
    if (!tags || tags.length === 0) return [];

    const rows = [];
    for (const item of tags) {
      const tag = await this.findOrCreateCatalogRow(
        Tag,
        { name: item.name, slug: item.slug },
        transaction
      );
      rows.push({ recipe_id: recipeId, tag_id: tag.id });
    }

    return RecipeTag.bulkCreate(rows, { transaction });
  }

  async replaceCategories(recipeId, categoryIds, transaction) {
    await RecipeCategory.destroy({ where: { recipe_id: recipeId }, transaction });
    if (!categoryIds || categoryIds.length === 0) return [];

    return RecipeCategory.bulkCreate(
      categoryIds.map(categoryId => ({ recipe_id: recipeId, category_id: categoryId })),
      { transaction }
    );
  }

  // Dùng để xác nhận mọi category_id client gửi lên đều có thật trước khi ghi.
  async findCategoriesByIds(ids, transaction = null) {
    if (!ids || ids.length === 0) return [];
    return Category.findAll({ where: { id: ids }, attributes: ['id'], transaction });
  }

  // Xoá recipe kèm toàn bộ dữ liệu con trong một transaction.
  // recipes là bảng paranoid nên bản thân recipe chỉ soft-delete, nhưng các
  // bảng nối (không paranoid) phải dọn tay để không còn dòng trỏ vào recipe đã xoá.
  async deleteWithChildren(recipeId) {
    return this.runInTransaction(async (t) => {
      await RecipeIngredient.destroy({ where: { recipe_id: recipeId }, transaction: t });
      await RecipeTag.destroy({ where: { recipe_id: recipeId }, transaction: t });
      await RecipeCategory.destroy({ where: { recipe_id: recipeId }, transaction: t });
      await RecipeStep.destroy({ where: { recipe_id: recipeId }, transaction: t });
      await RecipeImage.destroy({ where: { recipe_id: recipeId }, transaction: t });
      const deleted = await Recipe.destroy({ where: { id: recipeId }, transaction: t });
      return deleted > 0;
    });
  }

  // ------------------------------------------------------------------
  // VÒNG ĐỜI (Epic 1, Sprint B Phần 3.3)
  //
  //     CHỈ LƯU TRỮ (Bước 7). Không hàm nào ở đây quyết định KHI NÀO một công
  //     thức được xoá hay khôi phục - đó là việc của recipeLifecycle.adapter.
  // ------------------------------------------------------------------

  /** Nạp một công thức KỂ CẢ khi đã xoá mềm - Thùng rác chỉ chứa những dòng đó. */
  async findByIdIncludingDeleted(id) {
    return Recipe.findByPk(id, { paranoid: false });
  }

  /**
   * Đọc NHIỀU công thức theo danh sách id, kể cả dòng đã xoá mềm.
   *
   * Moderation Center (Epic 1, Sprint C) đọc lifecycle_events trước rồi mới cần
   * tiêu đề của từng mục: nếu không có hàm này thì một trang 20 dòng sẽ thành 20
   * lần findByIdIncludingDeleted - đúng bài học N+1 đã gặp ở supportEvent.
   * paranoid: false là bắt buộc, vì mục nằm trong Thùng rác chính là dòng đã xoá
   * mềm.
   */
  async findByIdsIncludingDeleted(ids) {
    if (!ids || !ids.length) return [];
    return Recipe.findAll({ where: { id: { [Op.in]: ids } }, paranoid: false });
  }

  /**
   * Ghi trạng thái vòng đời lên MỘT bản ghi đã nạp sẵn.
   * Dùng instance.update: update-theo-điều-kiện trên model paranoid tự chèn
   * "deleted_at IS NULL" nên không chạm được dòng trong Thùng rác.
   */
  async saveLifecycleState(entity, patch, options = {}) {
    return entity.update(patch, { transaction: options.transaction });
  }

  /**
   * Vào Thùng rác: CHỈ xoá mềm công thức, KHÔNG đụng một bảng con nào.
   *
   * Khác hẳn deleteWithChildren ở trên - và đây là điểm mấu chốt của Phần 3.3.
   * recipe_ingredients / recipe_tags / recipe_categories KHÔNG paranoid, nên
   * `destroy` trên chúng là xoá THẬT: một công thức được khôi phục sau đó sẽ
   * mất sạch nguyên liệu, thẻ và danh mục. Bảng con chỉ được dọn ở bước xoá
   * vĩnh viễn, khi đã thật sự không còn đường quay lại.
   *
   * Dòng con trỏ tới công thức đã xoá mềm không gây rò rỉ: mọi truy vấn công
   * khai đọc qua `recipes` (paranoid) nên công thức đó đã biến mất khỏi mọi
   * danh sách, tìm kiếm và bộ đếm.
   */
  async softDelete(id, options = {}) {
    return Recipe.destroy({ where: { id }, transaction: options.transaction });
  }

  async restoreRow(id, options = {}) {
    return Recipe.restore({ where: { id }, transaction: options.transaction });
  }

  /**
   * XOÁ THẬT.
   *
   * Sáu bảng con có khoá ngoại ON DELETE CASCADE nên MySQL tự dọn chúng
   * (recipe_categories, recipe_images, recipe_ingredients, recipe_steps,
   * recipe_tags, saved_recipes). Comments và likes thì KHÔNG - chúng đa hình,
   * không có khoá ngoại - nên phải dọn tay ở deleteInteractions().
   */
  async hardDelete(id, options = {}) {
    return Recipe.destroy({ where: { id }, force: true, transaction: options.transaction });
  }

  /**
   * Xoá bình luận và lượt thích của MỘT công thức.
   *
   * comments/likes dùng cặp (target_type, target_id) chứ không có khoá ngoại,
   * nên chúng KHÔNG bao giờ được CASCADE dọn hộ. Không gọi hàm này lúc xoá vĩnh
   * viễn thì chúng thành dòng mồ côi trỏ vào một id không còn tồn tại.
   */
  async deleteInteractions(id, options = {}) {
    const [comments, likes] = await Promise.all([
      Comment.destroy({ where: { target_type: 'recipe', target_id: id }, transaction: options.transaction }),
      Like.destroy({ where: { target_type: 'recipe', target_id: id }, transaction: options.transaction })
    ]);
    return { comments, likes };
  }

  /** Đếm tương tác - phục vụ metadata của sự kiện, không quyết định gì. */
  async countInteractions(id) {
    const [comments, likes, saves] = await Promise.all([
      Comment.count({ where: { target_type: 'recipe', target_id: id } }),
      Like.count({ where: { target_type: 'recipe', target_id: id } }),
      SavedRecipe.count({ where: { recipe_id: id } })
    ]);
    return { comments, likes, saves };
  }

  /** Danh sách theo trạng thái vòng đời - phục vụ Thùng rác. */
  async findByLifecycleState(state, { userId = null } = {}) {
    const where = { lifecycle_state: state };
    if (userId) where.user_id = userId;
    return Recipe.findAll({ where, paranoid: false, order: [['updated_at', 'DESC']] });
  }
}

module.exports = new RecipeRepository();
