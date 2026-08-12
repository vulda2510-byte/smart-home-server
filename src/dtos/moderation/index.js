'use strict';

/**
 * ĐIỂM VÀO DUY NHẤT của các hợp đồng Moderation (Epic 1, Sprint C Phần 2.5).
 *
 * Mọi tầng phía trên nạp DTO qua file này, không nạp thẳng từng file con: khi
 * một hợp đồng được tách hoặc gộp, chỗ phải sửa là đây chứ không phải mười chỗ
 * require rải rác.
 *
 * QUY TẮC KIẾN TRÚC (Nhiệm vụ 11):
 *
 *      Repository  KHÔNG dựng DTO. Nó trả bản ghi thô.
 *      Hydrator    dựng ModerationItem.
 *      Service     dựng Queue / Dashboard / Timeline / Module / Bulk DTO.
 *      Controller  KHÔNG dựng DTO. Nó chỉ bọc { success: true, ... } rồi gửi đi.
 *      Giao diện   CHỈ đọc DTO. Không bao giờ nhận bản ghi Sequelize.
 *
 * Mọi DTO ra khỏi tầng này đều đã bị ĐÓNG BĂNG SÂU, nên không tầng nào ở trên có
 * thể vá thêm một trường rồi coi đó là một phần của hợp đồng.
 */

const contract = require('./contract');
const pagination = require('./pagination.dto');
const permission = require('./permission.dto');
const filter = require('./filter.dto');
const moderationItem = require('./moderationItem.dto');
const queue = require('./queue.dto');
const moduleDto = require('./module.dto');
const timeline = require('./timeline.dto');
const dashboard = require('./dashboard.dto');
const bulk = require('./bulk.dto');

module.exports = {
  CONTRACT_VERSION: contract.CONTRACT_VERSION,

  // Công cụ dùng chung
  freezeDeep: contract.freezeDeep,
  toPlain: contract.toPlain,
  toIso: contract.toIso,

  // Bảng hằng của hợp đồng
  SORT_FIELDS: contract.SORT_FIELDS,
  SORT_FIELD_KEYS: contract.SORT_FIELD_KEYS,
  SUPPORTED_SORT_FIELDS: contract.SUPPORTED_SORT_FIELDS,
  SORT_DIRECTIONS: contract.SORT_DIRECTIONS,
  DEFAULT_SORT: contract.DEFAULT_SORT,
  FILTER_FIELDS: contract.FILTER_FIELDS,
  FILTER_FIELD_KEYS: contract.FILTER_FIELD_KEYS,
  PAGINATION_LIMITS: contract.PAGINATION_LIMITS,

  // Bộ dựng
  buildPagination: pagination.buildPagination,
  emptyPagination: pagination.emptyPagination,
  clampLimit: pagination.clampLimit,
  clampPage: pagination.clampPage,

  buildPermissions: permission.buildPermissions,
  PERMISSION_KEYS: permission.PERMISSION_KEYS,
  DENY_ALL: permission.DENY_ALL,

  buildFilter: filter.buildFilter,
  emptyFilter: filter.emptyFilter,
  buildSort: filter.buildSort,
  echoFilter: filter.echoFilter,
  describeFilterContract: filter.describeFilterContract,

  buildModerationItem: moderationItem.buildModerationItem,
  buildQueueDto: queue.buildQueueDto,

  buildModuleDto: moduleDto.buildModuleDto,
  MODULE_HEALTH: moduleDto.HEALTH,
  MODULE_ACTION_ORDER: moduleDto.ACTION_ORDER,

  buildTimelineDto: timeline.buildTimelineDto,
  buildTimelineEntry: timeline.buildTimelineEntry,

  buildDashboardDto: dashboard.buildDashboardDto,

  buildBulkResultDto: bulk.buildBulkResultDto,
  buildItemResult: bulk.buildItemResult,
  emptyBulkResult: bulk.emptyBulkResult,
  BULK_OUTCOMES: bulk.OUTCOMES
};
