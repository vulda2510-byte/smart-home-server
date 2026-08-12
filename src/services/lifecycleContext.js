'use strict';
const crypto = require('crypto');
const { LifecycleEvent } = require('../models');
const { DeleteStrategy, TEMPLATES } = require('./deleteStrategy');

/**
 * LIFECYCLE CONTEXT (Epic 1, Sprint B Phần 2) - mọi thứ engine cần cho MỘT lần
 * chuyển trạng thái, gói trong một vật thể.
 *
 * KHÔNG CÓ TRƯỜNG NGHIỆP VỤ NÀO ở đây: không tiêu đề, không chủ sở hữu, không
 * cuộc thi, không gói thành viên. Nếu một ngày có ai định thêm `contestId` vào
 * đây thì đó là dấu hiệu quy tắc nghiệp vụ đang rò rỉ vào engine - chỗ của nó
 * là adapter (Sprint A Quyết định 3).
 *
 * QUYỀN ĐƯỢC QUYẾT Ở NGOÀI (Sprint A Quyết định 9): `permission` mang KẾT QUẢ
 * đã quyết, không phải nguyên liệu để quyết. Engine chỉ đọc `allowed`. Nó không
 * bao giờ nhìn vào vai trò để tự kết luận - vì thế ở đây không có `access`,
 * không có `isAdmin`, không có `userId` trần.
 */

class LifecyclePermission {
  /**
   * @param {object} input
   * @param {string|null} input.actorId    NULL = hệ thống hoặc khách
   * @param {string} input.actorRole       owner | moderator | admin | system
   * @param {boolean} input.allowed        KẾT QUẢ đã quyết ở tầng trên
   * @param {string|null} input.reason     vì sao bị từ chối (để ghi nhật ký)
   */
  constructor({ actorId = null, actorRole = null, allowed = false, reason = null } = {}) {
    this.actorId = actorId || null;
    this.actorRole = actorRole || null;
    this.allowed = allowed === true;
    this.reason = reason || null;
    Object.freeze(this);
  }

  /** Lối tắt cho tự động hoá: hệ thống tự cho phép chính mình, và ghi rõ điều đó. */
  static system(reason = 'System action') {
    return new LifecyclePermission({
      actorId: null,
      actorRole: LifecycleEvent.ACTOR_ROLES.SYSTEM,
      allowed: true,
      reason
    });
  }

  static deny(reason, actorRole = null, actorId = null) {
    return new LifecyclePermission({ actorId, actorRole, allowed: false, reason });
  }
}

class LifecycleContext {
  /**
   * @param {object} input
   * @param {LifecyclePermission} input.permission  BẮT BUỘC
   * @param {object|null} input.adapter    adapter của module (Phần 3 mới có)
   * @param {DeleteStrategy|null} input.strategy
   * @param {string|null} input.reason     lý do người dùng nhập
   * @param {string} input.source          user | admin | system | automation | migration
   * @param {string|null} input.requestId  một lần gọi HTTP
   * @param {string|null} input.correlationId  một chuỗi nghiệp vụ nhiều bước
   * @param {string|null} input.batchId    một thao tác hàng loạt
   * @param {object} input.metadata        dữ liệu riêng của module, đi vào cột JSON
   */
  constructor({
    permission,
    adapter = null,
    strategy = null,
    reason = null,
    source = LifecycleEvent.SOURCES.SYSTEM,
    requestId = null,
    correlationId = null,
    batchId = null,
    metadata = null,
    timestamp = null
  } = {}) {
    if (!(permission instanceof LifecyclePermission)) {
      // Ném ngay thay vì mặc định "cho phép" hay "từ chối": một ngữ cảnh thiếu
      // quyền là lỗi lập trình, và đoán hộ theo hướng nào cũng sai.
      throw new Error('LifecycleContext requires a LifecyclePermission.');
    }
    if (strategy !== null && !(strategy instanceof DeleteStrategy)) {
      throw new Error('LifecycleContext strategy must be a DeleteStrategy.');
    }

    this.permission = permission;
    this.adapter = adapter;
    // Không có chiến lược thì mặc định là NEVER - im lặng cho qua nguy hiểm hơn
    // nhiều so với một lần từ chối thừa.
    this.strategy = strategy || TEMPLATES.NEVER;
    this.reason = reason || null;
    this.source = source;

    this.requestId = requestId || null;
    // Một chuỗi nghiệp vụ luôn có mã: nếu không tự sinh ở đây thì mọi sự kiện
    // rời rạc sẽ không bao giờ ghép lại được thành một câu chuyện.
    this.correlationId = correlationId || `lcr-${crypto.randomUUID()}`;
    this.batchId = batchId || null;

    this.metadata = metadata || null;
    this.timestamp = timestamp || new Date();
  }

  /** Người thao tác, dưới dạng engine ghi vào sự kiện. */
  get actor() {
    return {
      id: this.permission.actorId,
      role: this.permission.actorRole
    };
  }

  /** Ngữ cảnh con cho một phần tử trong thao tác hàng loạt - giữ nguyên batchId. */
  forItem(overrides = {}) {
    return new LifecycleContext({
      permission: this.permission,
      adapter: this.adapter,
      strategy: this.strategy,
      reason: this.reason,
      source: this.source,
      requestId: this.requestId,
      correlationId: this.correlationId,
      batchId: this.batchId,
      metadata: this.metadata,
      timestamp: this.timestamp,
      ...overrides
    });
  }
}

module.exports = { LifecycleContext, LifecyclePermission };
