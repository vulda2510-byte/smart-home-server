'use strict';

/**
 * Sprint 10 Part 3 - Membership Plans Management.
 *
 * Bổ sung phần "SẢN PHẨM" cho membership_plans (thứ người dùng mua) và ba bảng
 * phụ: quyền lợi, ma trận tính năng, lịch sử chỉnh sửa.
 *
 * KHÔNG đụng tới: price, name, billing_cycle, features, is_popular - đó là các
 * cột mà trang Membership, checkout, phân quyền (getPlanLadder) và toàn bộ
 * luồng subscription đang đọc. Mọi thứ thêm vào đều CÓ GIÁ TRỊ MẶC ĐỊNH nên
 * hệ thống đang chạy không đổi hành vi sau khi migrate.
 */

const PLAN_COLUMNS = {
    slug: { type: 'STRING', args: [80], allowNull: true },
    full_description: { type: 'TEXT', allowNull: true },
    badge: { type: 'STRING', args: [50], allowNull: true },
    ribbon: { type: 'STRING', args: [50], allowNull: true },
    icon: { type: 'STRING', args: [80], allowNull: true },
    theme_color: { type: 'STRING', args: [20], allowNull: true },
    display_order: { type: 'INTEGER', allowNull: false, defaultValue: 0 },
    yearly_price: { type: 'DECIMAL', args: [10, 2], allowNull: true },
    currency: { type: 'STRING', args: [10], allowNull: false, defaultValue: 'usd' },
    trial_days: { type: 'INTEGER', allowNull: false, defaultValue: 0 },
    renewal_discount: { type: 'DECIMAL', args: [5, 2], allowNull: false, defaultValue: 0 },
    visibility: { type: 'STRING', args: [20], allowNull: false, defaultValue: 'published' },
    allow_purchase: { type: 'BOOLEAN', allowNull: false, defaultValue: true },
    allow_renewal: { type: 'BOOLEAN', allowNull: false, defaultValue: true },
    allow_upgrade: { type: 'BOOLEAN', allowNull: false, defaultValue: true },
    allow_downgrade: { type: 'BOOLEAN', allowNull: false, defaultValue: true },
    // CHỈ LÀ SIÊU DỮ LIỆU: luồng thanh toán hiện tại dựng price_data ngay lúc
    // tạo phiên Stripe và KHÔNG đọc hai cột này - xem báo cáo Part 3.
    stripe_product_id: { type: 'STRING', args: [120], allowNull: true },
    stripe_price_id: { type: 'STRING', args: [120], allowNull: true }
};

/**
 * Danh mục tính năng khởi tạo - LÀ DỮ LIỆU, không phải code.
 * Admin thêm/sửa/xoá được, nên không có chữ nào của ma trận tính năng bị viết
 * cứng trong mã nguồn.
 */
const FEATURE_CATALOG = [
    ['recipes', 'recipes.unlimited', 'Unlimited Recipes', 'boolean', 10],
    ['recipes', 'recipes.premium', 'Premium Recipes', 'boolean', 20],
    ['recipes', 'recipes.download', 'Download Recipes', 'boolean', 30],
    ['tips', 'tips.premium', 'Premium Tips', 'boolean', 10],
    ['contest', 'contest.access', 'Contest Access', 'boolean', 10],
    ['contest', 'contest.max_entries', 'Max Entries', 'number', 20],
    ['announcement', 'announcement.send', 'Send Announcement', 'boolean', 10],
    ['support', 'support.priority', 'Priority Support', 'boolean', 10],
    ['profile', 'profile.premium_badge', 'Premium Badge', 'boolean', 10]
];

module.exports = {
    async up(queryInterface, Sequelize) {
        const { DataTypes } = Sequelize;
        const table = await queryInterface.describeTable('membership_plans');

        /**
         * Tạo bảng theo kiểu BỎ QUA NẾU ĐÃ CÓ.
         *
         * Migration này vốn đã tự nhận là chạy lại được (nó canh cột ở
         * PLAN_COLUMNS và bọc .catch cho addIndex), nhưng bốn lệnh createTable
         * bên dưới thì không - nên một lần chạy hỏng GIỮA CHỪNG sẽ khoá chết cả
         * chuỗi: lần chạy sau chết ngay ở "table already exists", và cách duy
         * nhất đi tiếp là xoá bảng bằng tay.
         *
         * Đây chính là tình huống đã xảy ra: vòng đổi collation phía dưới chết
         * SAU khi bốn bảng đã được tạo. Bịt chỗ này thì migration tự lành trên
         * một cơ sở dữ liệu đang dở dang, không cần một câu SQL thủ công nào.
         */
        const existingTables = (await queryInterface.showAllTables())
            .map(t => String(t && t.tableName ? t.tableName : t).toLowerCase());
        const createIfMissing = async (name, spec) => {
            if (!existingTables.includes(name.toLowerCase())) {
                await queryInterface.createTable(name, spec);
            }
        };

        const build = (spec) => ({
            type: spec.args ? DataTypes[spec.type](...spec.args) : DataTypes[spec.type],
            allowNull: spec.allowNull,
            defaultValue: spec.defaultValue
        });

        // Idempotent: chạy lại trên DB đã có cột thì bỏ qua, không ném lỗi.
        for (const [name, spec] of Object.entries(PLAN_COLUMNS)) {
            if (!table[name]) {
                await queryInterface.addColumn('membership_plans', name, build(spec));
            }
        }

        // Backfill: slug từ tên gói, display_order theo thứ tự giá tăng dần -
        // đúng thứ tự mà trang Membership và getPlanLadder đang dùng.
        const [plans] = await queryInterface.sequelize.query(
            'SELECT id, name, price FROM membership_plans ORDER BY price ASC, id ASC'
        );
        for (let i = 0; i < plans.length; i += 1) {
            const slug = String(plans[i].name).trim().toLowerCase()
                .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `plan-${plans[i].id}`;
            await queryInterface.sequelize.query(
                'UPDATE membership_plans SET slug = ?, display_order = ? WHERE id = ?',
                { replacements: [slug, (i + 1) * 10, plans[i].id] }
            );
        }

        await queryInterface.addIndex('membership_plans', ['slug'], {
            name: 'uq_membership_plans_slug', unique: true
        }).catch(() => {});
        await queryInterface.addIndex('membership_plans', ['visibility', 'display_order'], {
            name: 'idx_membership_plans_visibility_order'
        }).catch(() => {});

        // ----- Quyền lợi (Benefits) -----
        await createIfMissing('membership_plan_benefits', {
            id: { type: DataTypes.CHAR(36), primaryKey: true, allowNull: false },
            plan_id: {
                type: DataTypes.INTEGER, allowNull: false,
                references: { model: 'membership_plans', key: 'id' },
                onUpdate: 'CASCADE', onDelete: 'CASCADE'
            },
            title: { type: DataTypes.STRING(150), allowNull: false },
            description: { type: DataTypes.STRING(500), allowNull: true },
            icon: { type: DataTypes.STRING(80), allowNull: true },
            display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
            is_visible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
            created_at: { type: DataTypes.DATE, allowNull: false },
            updated_at: { type: DataTypes.DATE, allowNull: false },
            deleted_at: { type: DataTypes.DATE, allowNull: true }
        });
        await queryInterface.addIndex('membership_plan_benefits', ['plan_id', 'display_order'], {
            name: 'idx_plan_benefits_plan_order'
        }).catch(() => {});

        // ----- Danh mục tính năng -----
        await createIfMissing('membership_features', {
            id: { type: DataTypes.CHAR(36), primaryKey: true, allowNull: false },
            group_key: { type: DataTypes.STRING(60), allowNull: false },
            feature_key: { type: DataTypes.STRING(80), allowNull: false, unique: true },
            label: { type: DataTypes.STRING(150), allowNull: false },
            description: { type: DataTypes.STRING(255), allowNull: true },
            value_type: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'boolean' },
            display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
            created_at: { type: DataTypes.DATE, allowNull: false },
            updated_at: { type: DataTypes.DATE, allowNull: false },
            deleted_at: { type: DataTypes.DATE, allowNull: true }
        });

        // ----- Giá trị tính năng theo từng gói (ma trận) -----
        await createIfMissing('membership_plan_features', {
            id: { type: DataTypes.CHAR(36), primaryKey: true, allowNull: false },
            plan_id: {
                type: DataTypes.INTEGER, allowNull: false,
                references: { model: 'membership_plans', key: 'id' },
                onUpdate: 'CASCADE', onDelete: 'CASCADE'
            },
            feature_id: {
                type: DataTypes.CHAR(36), allowNull: false,
                references: { model: 'membership_features', key: 'id' },
                onUpdate: 'CASCADE', onDelete: 'CASCADE'
            },
            value: { type: DataTypes.STRING(255), allowNull: true },
            created_at: { type: DataTypes.DATE, allowNull: false },
            updated_at: { type: DataTypes.DATE, allowNull: false }
        });
        await queryInterface.addIndex('membership_plan_features', ['plan_id', 'feature_id'], {
            name: 'uq_plan_feature', unique: true
        }).catch(() => {});

        // ----- Lịch sử chỉnh sửa: CÙNG khuôn với setting_histories (Sprint 9) -----
        await createIfMissing('membership_plan_histories', {
            id: { type: DataTypes.CHAR(36), primaryKey: true, allowNull: false },
            plan_id: {
                type: DataTypes.INTEGER, allowNull: false,
                references: { model: 'membership_plans', key: 'id' },
                onUpdate: 'CASCADE', onDelete: 'CASCADE'
            },
            field: { type: DataTypes.STRING(100), allowNull: false },
            old_value: { type: DataTypes.TEXT, allowNull: true },
            new_value: { type: DataTypes.TEXT, allowNull: true },
            changed_by: { type: DataTypes.CHAR(36), allowNull: true },
            reason: { type: DataTypes.STRING(500), allowNull: true },
            created_at: { type: DataTypes.DATE, allowNull: false }
        });
        await queryInterface.addIndex('membership_plan_histories', ['plan_id', 'created_at'], {
            name: 'idx_plan_history_plan_created'
        }).catch(() => {});

        /**
         * Ép bốn bảng mới về ĐÚNG collation của các bảng sẵn có
         * (utf8mb4_unicode_ci).
         *
         * MySQL 8 mặc định tạo bảng mới với utf8mb4_0900_ai_ci, trong khi
         * users/membership_plans dùng utf8mb4_unicode_ci. Chỉ cần một phép JOIN
         * giữa hai bên (vd membership_plan_histories.changed_by = users.id) là
         * MySQL báo "Illegal mix of collations" và câu lệnh chết ngay.
         *
         * PHẢI TẮT KIỂM TRA KHOÁ NGOẠI trong lúc chuyển.
         *
         * membership_plan_features.feature_id có khoá ngoại trỏ tới
         * membership_features.id. Đổi collation của MỘT bên khiến hai bên lệch
         * kiểu trong chốc lát, và MySQL từ chối ngay giữa vòng lặp:
         *   "Referencing column 'feature_id' and referenced column 'id' in
         *    foreign key constraint membership_plan_features_ibfk_2 are
         *    incompatible."
         * Không có cặp SET FOREIGN_KEY_CHECKS này thì migration KHÔNG BAO GIỜ
         * chạy được trên một cơ sở dữ liệu mới - đúng cách
         * 20260812000002-fix-membership-plan-collation đang làm.
         */
        await queryInterface.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
        try {
            for (const t of ['membership_plan_benefits', 'membership_features',
                'membership_plan_features', 'membership_plan_histories']) {
                await queryInterface.sequelize.query(
                    `ALTER TABLE \`${t}\` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
                );
            }
        } finally {
            await queryInterface.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
        }

        // ----- Seed danh mục tính năng -----
        // Chỉ gieo khi bảng còn TRỐNG: chạy lại trên một cơ sở dữ liệu dở dang
        // không được phép nhân đôi danh mục (feature_key có ràng buộc duy nhất,
        // nên lần thứ hai sẽ chết chứ không âm thầm nhân bản).
        const [seeded] = await queryInterface.sequelize.query(
            'SELECT COUNT(*) AS c FROM membership_features'
        );
        if (Number(seeded[0].c) > 0) return;

        const now = new Date();
        await queryInterface.bulkInsert('membership_features', FEATURE_CATALOG.map(
            ([group_key, feature_key, label, value_type, display_order]) => ({
                id: require('crypto').randomUUID(),
                group_key, feature_key, label, value_type, display_order,
                description: null, created_at: now, updated_at: now, deleted_at: null
            })
        ));
    },

    async down(queryInterface) {
        await queryInterface.dropTable('membership_plan_histories');
        await queryInterface.dropTable('membership_plan_features');
        await queryInterface.dropTable('membership_features');
        await queryInterface.dropTable('membership_plan_benefits');

        await queryInterface.removeIndex('membership_plans', 'uq_membership_plans_slug').catch(() => {});
        await queryInterface.removeIndex('membership_plans', 'idx_membership_plans_visibility_order').catch(() => {});
        for (const name of Object.keys(PLAN_COLUMNS)) {
            await queryInterface.removeColumn('membership_plans', name).catch(() => {});
        }
    }
};
