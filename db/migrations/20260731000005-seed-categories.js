'use strict';

const crypto = require('crypto');

/**
 * Seed danh mục công thức.
 *
 * Trước đây bảng `categories` rỗng còn các nút lọc trên trang /recipes lại được
 * ghi cứng trong view (ALL / APPETIZERS / MAINS / ...) nên bấm vào không ra kết
 * quả nào. Sau khi seed, view đọc thẳng từ bảng này - không còn danh mục nào
 * nằm trong code.
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface) {
    const now = new Date();

    const categories = [
      { name: 'Appetizers', slug: 'appetizers', description: 'Small plates and starters to open a meal.', display_order: 1 },
      { name: 'Soups', slug: 'soups', description: 'Broths, bisques and hearty soups.', display_order: 2 },
      { name: 'Salads', slug: 'salads', description: 'Fresh, raw and composed salads.', display_order: 3 },
      { name: 'Main Courses', slug: 'main-courses', description: 'Centrepiece dishes for lunch and dinner.', display_order: 4 },
      { name: 'Seafood', slug: 'seafood', description: 'Fish and shellfish preparations.', display_order: 5 },
      { name: 'Pasta & Rice', slug: 'pasta-rice', description: 'Pasta, risotto, noodles and rice dishes.', display_order: 6 },
      { name: 'Vegetarian', slug: 'vegetarian', description: 'Meat-free cooking.', display_order: 7 },
      { name: 'Vegan', slug: 'vegan', description: 'Entirely plant-based recipes.', display_order: 8 },
      { name: 'Desserts', slug: 'desserts', description: 'Sweet courses, cakes and pastries.', display_order: 9 },
      { name: 'Baking', slug: 'baking', description: 'Breads, doughs and oven work.', display_order: 10 },
      { name: 'Breakfast', slug: 'breakfast', description: 'Morning plates and brunch.', display_order: 11 },
      { name: 'Drinks', slug: 'drinks', description: 'Cocktails, infusions and soft drinks.', display_order: 12 },
      { name: 'Sauces & Basics', slug: 'sauces-basics', description: 'Stocks, sauces and foundation techniques.', display_order: 13 }
    ];

    // Idempotent: chỉ chèn slug chưa tồn tại để chạy lại migration không đụng
    // ràng buộc uq_categories_slug. Kiểm tra cả bản ghi đã soft-delete vì
    // UNIQUE ở tầng DB vẫn tính những dòng đó.
    const [existingRows] = await queryInterface.sequelize.query(
      'SELECT slug FROM categories WHERE slug IN (:slugs)',
      { replacements: { slugs: categories.map(c => c.slug) } }
    );
    const existingSlugs = new Set(existingRows.map(r => r.slug));

    const toInsert = categories
      .filter(c => !existingSlugs.has(c.slug))
      .map(c => ({
        id: crypto.randomUUID(),
        name: c.name,
        slug: c.slug,
        description: c.description,
        parent_id: null,
        display_order: c.display_order,
        created_at: now,
        updated_at: now,
        deleted_at: null
      }));

    if (toInsert.length > 0) {
      await queryInterface.bulkInsert('categories', toInsert);
    }
  },

  async down(queryInterface) {
    // Chỉ gỡ đúng các slug do migration này tạo, không đụng danh mục người dùng thêm sau.
    await queryInterface.bulkDelete('categories', {
      slug: [
        'appetizers', 'soups', 'salads', 'main-courses', 'seafood', 'pasta-rice',
        'vegetarian', 'vegan', 'desserts', 'baking', 'breakfast', 'drinks', 'sauces-basics'
      ]
    });
  }
};
