'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('user_subscriptions');

    // Tham chiếu thanh toán Stripe. UNIQUE để webhook và trang /membership/success
    // có thể chạy đồng thời mà không tạo 2 subscription cho cùng 1 lần thanh toán.
    if (!table.stripe_session_id) {
      await queryInterface.addColumn('user_subscriptions', 'stripe_session_id', {
        type: Sequelize.STRING(255),
        allowNull: true
      });
      await queryInterface.addConstraint('user_subscriptions', {
        fields: ['stripe_session_id'],
        type: 'unique',
        name: 'uq_subscriptions_stripe_session_id'
      });
    }

    if (!table.stripe_payment_intent_id) {
      await queryInterface.addColumn('user_subscriptions', 'stripe_payment_intent_id', {
        type: Sequelize.STRING(255),
        allowNull: true
      });
    }

    // Số tiền thực tế đã thu (giá gói * số kỳ), tách khỏi membership_plans.price
    // vì giá gói có thể thay đổi sau khi user đã mua.
    if (!table.amount_paid) {
      await queryInterface.addColumn('user_subscriptions', 'amount_paid', {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: true
      });
    }

    if (!table.currency) {
      await queryInterface.addColumn('user_subscriptions', 'currency', {
        type: Sequelize.STRING(3),
        allowNull: true,
        defaultValue: 'usd'
      });
    }

    if (!table.billing_periods) {
      await queryInterface.addColumn('user_subscriptions', 'billing_periods', {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 1
      });
    }

    if (!table.cancelled_at) {
      await queryInterface.addColumn('user_subscriptions', 'cancelled_at', {
        type: Sequelize.DATE,
        allowNull: true
      });
    }

    const indexes = await queryInterface.showIndex('user_subscriptions');
    if (!indexes.some(i => i.name === 'idx_subscriptions_user_status')) {
      await queryInterface.addIndex('user_subscriptions', ['user_id', 'status', 'end_date'], {
        name: 'idx_subscriptions_user_status'
      });
    }
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('user_subscriptions', 'idx_subscriptions_user_status').catch(() => {});
    await queryInterface.removeConstraint('user_subscriptions', 'uq_subscriptions_stripe_session_id');
    await queryInterface.removeColumn('user_subscriptions', 'cancelled_at');
    await queryInterface.removeColumn('user_subscriptions', 'billing_periods');
    await queryInterface.removeColumn('user_subscriptions', 'currency');
    await queryInterface.removeColumn('user_subscriptions', 'amount_paid');
    await queryInterface.removeColumn('user_subscriptions', 'stripe_payment_intent_id');
    await queryInterface.removeColumn('user_subscriptions', 'stripe_session_id');
  }
};
