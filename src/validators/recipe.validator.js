'use strict';
const { body, param, query, validationResult } = require('express-validator');
const { Recipe } = require('../models');

// Danh sách hợp lệ lấy từ model để validator, service và view không lệch nhau.
const DIFFICULTIES = Recipe.DIFFICULTY;
const STATUSES = Object.values(Recipe.STATUS);
const SORT_OPTIONS = ['newest', 'oldest', 'popular'];

// Cho phép client gửi 'easy' hoặc 'Easy' - service sẽ chuẩn hoá lại sau.
const isDifficulty = value =>
  DIFFICULTIES.some(d => d.toLowerCase() === String(value).trim().toLowerCase());

const createRecipe = [
  body('title')
    .notEmpty().withMessage('Title is required')
    .isString().withMessage('Title must be a string')
    .isLength({ max: 255 }).withMessage('Title must not exceed 255 characters'),
  // slug không bắt buộc: service tự sinh từ title nếu thiếu.
  body('slug')
    .optional({ values: 'falsy' })
    .isString().withMessage('Slug must be a string')
    .isLength({ max: 255 }).withMessage('Slug must not exceed 255 characters'),
  body('description')
    .optional()
    .isString().withMessage('Description must be a string'),
  body('prep_time_minutes')
    .optional({ values: 'falsy' })
    .isInt({ min: 0 }).withMessage('Prep time must be an integer not less than 0'),
  body('cook_time_minutes')
    .optional({ values: 'falsy' })
    .isInt({ min: 0 }).withMessage('Cook time must be an integer not less than 0'),
  body('servings')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Servings must be an integer not less than 1'),
  body('difficulty')
    .optional({ values: 'falsy' })
    .custom(isDifficulty).withMessage(`Difficulty must be one of: ${DIFFICULTIES.join(', ')}`),
  body('status')
    .optional({ values: 'falsy' })
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  body('thumbnail_url')
    .optional({ values: 'falsy' })
    .isString().withMessage('Thumbnail URL must be a string')
    .isLength({ max: 255 }).withMessage('Thumbnail URL must not exceed 255 characters'),
  // is_premium / is_featured vẫn được validate kiểu, nhưng service mới là nơi
  // quyết định có ghi hay không (chỉ admin).
  body('is_premium')
    .optional()
    .isBoolean().withMessage('is_premium must be true or false'),
  body('is_featured')
    .optional()
    .isBoolean().withMessage('is_featured must be true or false'),
  // Cấp gói bắt buộc để xem bài. null/'' = miễn phí. Chỉ kiểm tra kiểu ở đây;
  // service đối chiếu id với membership_plans và cũng chỉ cho admin đặt.
  body('required_plan_id')
    .optional({ nullable: true })
    .custom(v => v === null || v === '' || /^\d+$/.test(String(v)))
    .withMessage('required_plan_id must be a membership plan id or null')
];

/**
 * Ràng buộc cho dữ liệu con (Task 7).
 *
 * Áp dụng chung cho cả create và update. Nếu client KHÔNG gửi khoá nào (vd chỉ
 * đổi tiêu đề) thì toàn bộ rule của khoá đó không chạy - service cũng bỏ qua,
 * nên update từng phần không làm mất nguyên liệu / bước đang có.
 *
 * Giới hạn độ dài bám đúng kiểu cột trong DB để lỗi được báo là 400 thay vì
 * vỡ ở tầng MySQL.
 */
const nestedRecipeRules = [
  // --- Nguyên liệu (recipe_ingredients + ingredients) ---
  body('ingredients')
    .optional()
    .isArray({ max: 100 }).withMessage('Ingredients must be a list of at most 100 items'),
  body('ingredients.*.name')
    .notEmpty().withMessage('Every ingredient needs a name')
    .bail()
    .isString()
    .isLength({ max: 100 }).withMessage('Ingredient name must not exceed 100 characters'),
  body('ingredients.*.quantity')
    .notEmpty().withMessage('Every ingredient needs a quantity')
    .bail()
    .isFloat({ min: 0 }).withMessage('Ingredient quantity must be a number not less than 0'),
  body('ingredients.*.unit')
    .notEmpty().withMessage('Every ingredient needs a unit')
    .bail()
    .isString()
    .isLength({ max: 50 }).withMessage('Ingredient unit must not exceed 50 characters'),
  body('ingredients.*.note')
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 255 }).withMessage('Ingredient note must not exceed 255 characters'),

  // --- Các bước nấu (recipe_steps) ---
  body('steps')
    .optional()
    .isArray({ max: 100 }).withMessage('Steps must be a list of at most 100 items'),
  body('steps.*.instruction')
    .notEmpty().withMessage('Every step needs an instruction')
    .bail()
    .isString(),
  body('steps.*.title')
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 255 }).withMessage('Step title must not exceed 255 characters'),
  body('steps.*.image_url')
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 255 }).withMessage('Step image URL must not exceed 255 characters'),

  // --- Ảnh (recipe_images) ---
  body('images')
    .optional()
    .isArray({ max: 20 }).withMessage('Images must be a list of at most 20 items'),
  body('images.*.image_url')
    .notEmpty().withMessage('Every image needs a URL')
    .bail()
    .isString()
    .isLength({ max: 255 }).withMessage('Image URL must not exceed 255 characters'),
  body('images.*.alt_text')
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 255 }).withMessage('Image alt text must not exceed 255 characters'),

  // --- Tag (recipe_tags + tags) : nhận mảng hoặc chuỗi "a, b, c" ---
  body('tags')
    .optional()
    .custom(value => Array.isArray(value) || typeof value === 'string')
    .withMessage('Tags must be a list or a comma-separated string')
    .bail()
    .custom(value => {
      const names = Array.isArray(value)
        ? value.map(v => (typeof v === 'object' && v !== null ? v.name : v))
        : String(value).split(',');
      if (names.length > 30) throw new Error('A recipe can have at most 30 tags');
      for (const name of names) {
        if (String(name ?? '').trim().length > 50) {
          throw new Error('Each tag must not exceed 50 characters');
        }
      }
      return true;
    }),

  // --- Danh mục (recipe_categories) : chỉ kiểm tra kiểu, sự tồn tại do
  //     service đối chiếu lại với bảng categories trong cùng transaction ---
  body('categories')
    .optional()
    .isArray({ max: 10 }).withMessage('Categories must be a list of at most 10 items'),
  body('categories.*')
    .optional()
    .isString().withMessage('Each category must be an id')
    .isLength({ max: 100 }).withMessage('Invalid category id')
];

const updateRecipe = [
  body('title')
    .optional({ values: 'falsy' })
    .isString().withMessage('Title must be a string')
    .isLength({ max: 255 }).withMessage('Title must not exceed 255 characters'),
  body('slug')
    .optional({ values: 'falsy' })
    .isString().withMessage('Slug must be a string')
    .isLength({ max: 255 }).withMessage('Slug must not exceed 255 characters'),
  body('description')
    .optional()
    .isString().withMessage('Description must be a string'),
  body('prep_time_minutes')
    .optional({ values: 'falsy' })
    .isInt({ min: 0 }).withMessage('Prep time must be an integer not less than 0'),
  body('cook_time_minutes')
    .optional({ values: 'falsy' })
    .isInt({ min: 0 }).withMessage('Cook time must be an integer not less than 0'),
  body('servings')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Servings must be an integer not less than 1'),
  body('difficulty')
    .optional({ values: 'falsy' })
    .custom(isDifficulty).withMessage(`Difficulty must be one of: ${DIFFICULTIES.join(', ')}`),
  body('status')
    .optional({ values: 'falsy' })
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  body('thumbnail_url')
    .optional({ values: 'falsy' })
    .isString().withMessage('Thumbnail URL must be a string')
    .isLength({ max: 255 }).withMessage('Thumbnail URL must not exceed 255 characters'),
  body('is_premium')
    .optional()
    .isBoolean().withMessage('is_premium must be true or false'),
  body('is_featured')
    .optional()
    .isBoolean().withMessage('is_featured must be true or false'),
  // Cấp gói bắt buộc để xem bài. null/'' = miễn phí. Chỉ kiểm tra kiểu ở đây;
  // service đối chiếu id với membership_plans và cũng chỉ cho admin đặt.
  body('required_plan_id')
    .optional({ nullable: true })
    .custom(v => v === null || v === '' || /^\d+$/.test(String(v)))
    .withMessage('required_plan_id must be a membership plan id or null')
];

// Chặn tham số phân trang / sắp xếp rác trước khi xuống repository.
// Lưu ý: status và is_premium KHÔNG được validator quyết định - service mới là
// nơi bỏ qua chúng nếu người xem không đủ quyền.
const listRecipes = [
  query('page')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 }).withMessage('Page must be a positive integer')
    .toInt(),
  query('limit')
    .optional({ values: 'falsy' })
    .isInt({ min: 1, max: 50 }).withMessage('Limit must be between 1 and 50')
    .toInt(),
  query('search')
    .optional()
    .isString()
    .isLength({ max: 120 }).withMessage('Search term is too long')
    .trim(),
  query('category')
    .optional()
    .isString()
    .isLength({ max: 120 }).withMessage('Category filter is invalid')
    .trim(),
  query('difficulty')
    .optional({ values: 'falsy' })
    .custom(isDifficulty).withMessage(`Difficulty must be one of: ${DIFFICULTIES.join(', ')}`),
  query('sort')
    .optional({ values: 'falsy' })
    .isIn(SORT_OPTIONS).withMessage(`Sort must be one of: ${SORT_OPTIONS.join(', ')}`),
  // status / is_premium chỉ được TIẾP NHẬN ở đây; quyền dùng chúng do
  // recipeService.buildScope() quyết định (admin mới xem được bản nháp).
  query('status')
    .optional({ values: 'falsy' })
    .isIn(STATUSES).withMessage(`Status must be one of: ${STATUSES.join(', ')}`),
  query('is_premium')
    .optional({ values: 'falsy' })
    .isIn(['true', 'false']).withMessage('is_premium must be true or false'),
  // Bộ lọc theo cấp gói ở trang quản trị: 'none' = bài miễn phí.
  query('required_plan_id')
    .optional({ values: 'falsy' })
    .custom(v => v === 'none' || /^\d+$/.test(String(v)))
    .withMessage('required_plan_id filter must be a plan id or "none"')
];

const recipeIdParam = [
  param('id')
    .notEmpty().withMessage('Recipe id is required')
    .isString()
];

// Giống membership.validator: API trả JSON, trang web thì render lỗi.
function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();

  const message = errors.array()[0].msg;
  if (req.originalUrl.startsWith('/api')) {
    return res.status(400).json({ success: false, message });
  }
  return res.status(400).render('error', {
    title: 'Invalid Request - James Thew',
    message
  });
}

module.exports = {
  createRecipe: [...createRecipe, ...nestedRecipeRules],
  updateRecipe: [...updateRecipe, ...nestedRecipeRules],
  listRecipes,
  recipeIdParam,
  handleValidation
};
