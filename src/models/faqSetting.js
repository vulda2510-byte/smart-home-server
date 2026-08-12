'use strict';
const { Model } = require('sequelize');

/**
 * FAQ SETTING (Sprint 8, Phần 2) - cấu hình của riêng FAQ Center.
 *
 * MỘT DÒNG DUY NHẤT, id = 1. Service luôn đọc đúng dòng đó và tự tạo lại nếu
 * thiếu, nên không bao giờ tồn tại hai bộ cấu hình mâu thuẫn nhau.
 *
 * Vì sao là bảng riêng chứ không phải một bảng cài đặt chung: "Website MAIN
 * Settings" là hạng mục RIÊNG chưa tới lượt làm. Dựng sẵn một kho cài đặt toàn
 * cục ở đây sẽ lấn sang phạm vi đó và gần như chắc chắn phải làm lại.
 *
 * Đề bài yêu cầu ngưỡng gộp trùng "admin may configure" (mặc định 10) và nói rõ
 * hành vi tạo FAQ nháp "should be configurable later. Keep the logic
 * centralized" - nên cả ba tham số nằm đúng ở đây, và faqQuestion.service là nơi
 * duy nhất đọc chúng.
 */
module.exports = (sequelize, DataTypes) => {
  class FaqSetting extends Model {
    static associate(models) {
      FaqSetting.belongsTo(models.User, { as: 'editor', foreignKey: 'updated_by' });
    }
  }

  // Khoá của dòng cấu hình duy nhất. Service tham chiếu hằng số này thay vì viết
  // số 1 rải rác nhiều nơi.
  FaqSetting.SINGLETON_ID = 1;

  // Giá trị mặc định - dùng khi bảng chưa có dòng nào (cài đặt mới, hoặc ai đó
  // xoá nhầm). Trùng đúng với giá trị migration đã chèn.
  FaqSetting.DEFAULTS = Object.freeze({
    duplicate_threshold: 10,
    auto_draft_enabled: true,
    auto_draft_answer: 'This topic is currently under review by our support team.'
  });

  FaqSetting.init({
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      allowNull: false
    },
    /**
     * Số lần một câu hỏi phải được hỏi trước khi hệ thống tự dựng FAQ nháp.
     *
     * Chặn dưới ở 2 tại tầng service: đặt 1 sẽ biến MỌI câu hỏi thành FAQ nháp
     * ngay khi vừa gửi, tức là bỏ hẳn bước duyệt mà đề bài yêu cầu.
     */
    duplicate_threshold: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: FaqSetting.DEFAULTS.duplicate_threshold
    },
    auto_draft_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: FaqSetting.DEFAULTS.auto_draft_enabled
    },
    auto_draft_answer: {
      type: DataTypes.TEXT,
      allowNull: false
    },
    updated_by: { type: DataTypes.CHAR(100), allowNull: true }
  }, {
    sequelize,
    modelName: 'FaqSetting',
    tableName: 'faq_settings',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
  });

  return FaqSetting;
};
