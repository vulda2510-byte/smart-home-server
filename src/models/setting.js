'use strict';
const { Model } = require('sequelize');

/**
 * MOT dong cau hinh. Day la nguon du lieu CHUNG cho toan bo site (Sprint 9
 * Part 1) - setting.service la noi DUY NHAT doc/ghi/ep kieu bang nay.
 *
 * `Setting.TYPES` liet ke moi kieu du lieu ho tro, dung chung boi validator,
 * service va view - khong noi nao tu viet lai danh sach kieu bang tay.
 */
module.exports = (sequelize, DataTypes) => {
  class Setting extends Model {
    static associate(models) {
      Setting.belongsTo(models.SettingGroup, { as: 'group', foreignKey: 'group_id' });
      Setting.hasMany(models.SettingHistory, { as: 'history', foreignKey: 'setting_id' });
    }
  }

  Setting.TYPES = {
    BOOLEAN: 'boolean',
    INTEGER: 'integer',
    FLOAT: 'float',
    STRING: 'string',
    TEXT: 'text',
    JSON: 'json',
    ENUM: 'enum',
    URL: 'url',
    EMAIL: 'email',
    COLOR: 'color',
    PERCENTAGE: 'percentage',
    DURATION: 'duration',
    PASSWORD: 'password',
    CRON: 'cron',
    FILE_PATH: 'file_path'
  };

  // Pham vi cho cac module tuong lai loc theo (Sprint 9 Part 2). Chi la
  // gia tri STRING goi y, khong phai ENUM cot DB, de them scope moi khong
  // can sua schema.
  Setting.SCOPES = {
    GLOBAL: 'global',
    MEMBERSHIP: 'membership',
    RECIPE: 'recipe',
    TIP: 'tip',
    CONTEST: 'contest',
    ANNOUNCEMENT: 'announcement',
    SUPPORT: 'support',
    FAQ: 'faq',
    RULES: 'rules',
    AUTOMATION: 'automation',
    SECURITY: 'security',
    MAINTENANCE: 'maintenance'
  };

  Setting.init({
    id: {
      type: DataTypes.CHAR(36),
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
      allowNull: false
    },
    group_id: { type: DataTypes.CHAR(36), allowNull: false },
    key: { type: DataTypes.STRING(150), allowNull: false, unique: true },
    label: { type: DataTypes.STRING(150), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: true },
    type: {
      type: DataTypes.ENUM(...Object.values(Setting.TYPES)),
      allowNull: false,
      defaultValue: Setting.TYPES.STRING
    },
    value: { type: DataTypes.TEXT, allowNull: true },
    default_value: { type: DataTypes.TEXT, allowNull: true },
    minimum_value: { type: DataTypes.STRING(255), allowNull: true },
    maximum_value: { type: DataTypes.STRING(255), allowNull: true },
    allowed_values: { type: DataTypes.JSON, allowNull: true },
    validation_regex: { type: DataTypes.STRING(500), allowNull: true },
    placeholder: { type: DataTypes.STRING(255), allowNull: true },
    help_text: { type: DataTypes.TEXT, allowNull: true },
    is_required: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    is_editable: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    is_visible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    requires_restart: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    is_dangerous: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    is_experimental: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    display_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    // --- Sprint 9 Part 2 foundation improvements ---
    priority: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    allow_environment_override: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    environment_key: { type: DataTypes.STRING(150), allowNull: true },
    is_internal: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    scope: { type: DataTypes.STRING(100), allowNull: false, defaultValue: Setting.SCOPES.GLOBAL }
  }, {
    sequelize,
    modelName: 'Setting',
    tableName: 'settings',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });

  return Setting;
};
