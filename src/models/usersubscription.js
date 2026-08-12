'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class UserSubscription extends Model {
    static associate(models) {
      if (models.User) {
        UserSubscription.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
      }
      if (models.MembershipPlan) {
        UserSubscription.belongsTo(models.MembershipPlan, { foreignKey: 'plan_id', as: 'plan' });
      }
    }
  }

  /**
   * Các trạng thái hợp lệ. 'active' là trạng thái duy nhất cấp quyền truy cập.
   *
   * PENDING và PAST_DUE (Sprint 10 Part 1 - Membership Admin Center) là hai
   * trạng thái CẤU TRÚC được thêm để bảng quản trị và bộ lọc có đủ 5 badge theo
   * đúng yêu cầu. Luồng thanh toán hiện tại (Stripe mode: 'payment', xem
   * membership.service.createCheckoutSession) là thu tiền MỘT LẦN và ĐỒNG BỘ:
   * activateFromSession chỉ tạo một dòng SAU KHI Stripe xác nhận
   * payment_status === 'paid', nên không có cơ chế nào trong dự án hiện sinh ra
   * một subscription ở trạng thái PENDING (chờ thanh toán) hay PAST_DUE (thu
   * tiền định kỳ thất bại - dự án không có billing định kỳ). Hai giá trị này vì
   * vậy tồn tại trong danh sách lựa chọn nhưng sẽ luôn rỗng cho tới khi một luồng
   * thanh toán khác (vd Stripe subscription mode) được xây trong sprint sau.
   */
  UserSubscription.STATUS = {
    ACTIVE: 'active',
    PENDING: 'pending',
    PAST_DUE: 'past_due',
    EXPIRED: 'expired',
    CANCELLED: 'cancelled'
  };

  UserSubscription.STATUS_LABELS = {
    active: 'Active',
    pending: 'Pending',
    past_due: 'Past Due',
    expired: 'Expired',
    cancelled: 'Cancelled'
  };

  UserSubscription.init({
    id: {
      // CHAR(100) để khớp đúng cột trong DB (migration create-user-subscriptions).
      type: DataTypes.CHAR(100),
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true
    },
    user_id: {
      type: DataTypes.CHAR(100),
      allowNull: false
    },
    plan_id: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    status: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: 'active'
    },
    start_date: {
      type: DataTypes.DATE,
      allowNull: false
    },
    end_date: {
      type: DataTypes.DATE,
      allowNull: true
    },
    auto_renew: {
      // Luôn false: đây là thanh toán một lần (Stripe mode: 'payment'),
      // không phải subscription định kỳ nên không có gì để tự động gia hạn.
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    // Tham chiếu thanh toán - bằng chứng duy nhất cho thấy subscription này đã được trả tiền.
    stripe_session_id: {
      type: DataTypes.STRING(255),
      allowNull: true,
      unique: true
    },
    stripe_payment_intent_id: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    // Số tiền thực thu, chốt tại thời điểm mua (membership_plans.price có thể đổi sau).
    amount_paid: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: true
    },
    currency: {
      type: DataTypes.STRING(3),
      allowNull: true,
      defaultValue: 'usd'
    },
    // Số kỳ đã mua (1x / 5x / 10x) - dùng để tính end_date.
    billing_periods: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1
    },
    cancelled_at: {
      type: DataTypes.DATE,
      allowNull: true
    },
    // Sprint 10 Part 1: true khi dòng này thay thế MỘT subscription active
    // trước đó của CÙNG người dùng trên ĐÚNG plan_id này (mua lại đúng gói
    // đang có) - đúng định nghĩa `renewed` mà activateFromSession() đã tính từ
    // trước để chọn câu thông báo. Khác plan_id (nâng/hạ cấp) hoặc không có
    // subscription trước đó (thuê bao mới) đều là false.
    is_renewal: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    }
  }, {
    sequelize,
    modelName: 'UserSubscription',
    tableName: 'user_subscriptions',
    freezeTableName: true,
    timestamps: true,
    paranoid: true,
    underscored: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    deletedAt: 'deleted_at'
  });

  return UserSubscription;
};