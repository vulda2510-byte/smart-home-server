'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class MembershipPlan extends Model {
    static associate(models) {
      if (models.UserSubscription) {
        MembershipPlan.hasMany(models.UserSubscription, { foreignKey: 'plan_id', as: 'subscriptions' });
      }
      if (models.MembershipPlanBenefit) {
        MembershipPlan.hasMany(models.MembershipPlanBenefit, { foreignKey: 'plan_id', as: 'benefits' });
      }
      if (models.MembershipPlanFeature) {
        MembershipPlan.hasMany(models.MembershipPlanFeature, { foreignKey: 'plan_id', as: 'planFeatures' });
      }
      if (models.MembershipPlanHistory) {
        MembershipPlan.hasMany(models.MembershipPlanHistory, { foreignKey: 'plan_id', as: 'histories' });
      }
    }
  }

  // Ba trạng thái hiển thị của một SẢN PHẨM gói (khác hoàn toàn với status của
  // một subscription): published = bán công khai, hidden = còn dùng được nhưng
  // không hiện trên trang Membership, internal = chỉ dành cho quản trị.
  MembershipPlan.VISIBILITY = { PUBLISHED: 'published', HIDDEN: 'hidden', INTERNAL: 'internal' };
  MembershipPlan.VISIBILITY_LABELS = {
    published: 'Published', hidden: 'Hidden', internal: 'Internal'
  };

  MembershipPlan.init({
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false
    },
    name: {
      type: DataTypes.STRING(50),
      allowNull: false
    },
    price: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0.00
    },
    billing_cycle: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: 'monthly'
    },
    description: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    features: {
      type: DataTypes.JSON,
      allowNull: true
    },
    // "Featured" của Plan Editor chính là cột này - không thêm cột thứ hai cho
    // cùng một ý nghĩa (trang Membership đã dùng nó để chọn thẻ nổi bật).
    is_popular: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },

    // ----- Sprint 10 Part 3: phần SẢN PHẨM của gói -----
    slug: { type: DataTypes.STRING(80), allowNull: true },
    full_description: { type: DataTypes.TEXT, allowNull: true },
    badge: { type: DataTypes.STRING(50), allowNull: true },
    ribbon: { type: DataTypes.STRING(50), allowNull: true },
    icon: { type: DataTypes.STRING(80), allowNull: true },
    theme_color: { type: DataTypes.STRING(20), allowNull: true },
    display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    yearly_price: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
    currency: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'usd' },
    trial_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    renewal_discount: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
    visibility: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'published' },
    allow_purchase: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    allow_renewal: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    allow_upgrade: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    allow_downgrade: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    stripe_product_id: { type: DataTypes.STRING(120), allowNull: true },
    stripe_price_id: { type: DataTypes.STRING(120), allowNull: true },

    /**
     * Trục VÒNG ĐỜI (Epic 1, Sprint B Phần 3.6) - độc lập với `visibility`.
     *
     * visibility      = gói có bán công khai không (published/hidden/internal).
     * lifecycle_state = gói còn dùng được không (active / archived).
     *
     * CHỈ CÓ HAI GIÁ TRỊ. Gói không bao giờ tới 'trash' hay 'purged': thuê bao
     * trỏ vào gói bằng khoá ngoại ON DELETE RESTRICT, và công thức thu phí trỏ
     * vào bằng ON DELETE SET NULL - xoá cứng một gói vừa bị cơ sở dữ liệu từ
     * chối, vừa (nếu lách được) sẽ biến công thức trả phí thành miễn phí.
     */
    lifecycle_state: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: 'active'
    },
    // Luôn NULL ở module này - giữ cho mọi bảng cùng hình dạng cột.
    purge_after: { type: DataTypes.DATE, allowNull: true }
  }, {
    sequelize,
    modelName: 'MembershipPlan',
    tableName: 'membership_plans',
    freezeTableName: true,
    timestamps: true,
    paranoid: true,
    underscored: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return MembershipPlan;
};
