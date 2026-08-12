// public/js/moderation-ui.js
// Thành phần dùng CHUNG của Moderation Center (Epic 1, Sprint C Phần 4).
//
// Trang Queue, trang Trash Center và trang Item Detail đều nạp tệp này. Mọi thứ
// ở đây làm việc với hợp đồng ĐÃ ĐÓNG BĂNG (ModerationItem, Queue, Timeline,
// Permission, Pagination DTO) và KHÔNG biết module nào có bảng gì.
//
// KHÔNG CÓ QUY TẮC NGHIỆP VỤ Ở ĐÂY. Tệp này không quyết định mục nào được khôi
// phục, xoá vĩnh viễn hay lưu trữ; nó chỉ đọc `item.permissions` mà backend đã
// quyết. Nút bị ẩn hay bị làm mờ chỉ là tiện ích hiển thị - backend vẫn là nơi
// duy nhất cho phép hay từ chối, và mọi câu trả lời 401/403/409 của nó đều được
// hiển thị nguyên vẹn thay vì bị nuốt.
//
// Sprint G Phần 1: các hàm không gắn với hợp đồng Moderation (định dạng, nhãn
// trạng thái, hộp thoại xác nhận, dải thông báo, đọc lỗi backend) đã chuyển
// sang public/js/lifecycle-ui.js để mọi trang trong site dùng lại được, không
// riêng khu quản trị. Tệp này giờ chỉ còn giữ phần THẬT SỰ riêng của Moderation:
// bảng ACTIONS/resolveAction đọc đúng hợp đồng ModerationItem. `window.ModerationUI`
// vẫn xuất đủ mọi hàm như trước - trang nào đang gọi nó không cần sửa gì.

(function (window) {
    'use strict';

    const Core = window.LifecycleUI;
    if (!Core) {
        throw new Error('moderation-ui.js requires lifecycle-ui.js to be loaded first.');
    }
    const { esc, humanise, stamp, num, stateBadge, chip, emptyState,
        describeError, request, confirmAction, notice } = Core;

    // ==============================================================
    // 2. ĐƯỜNG GỌI HÀNH ĐỘNG
    //
    // ModerationItem cho biết người xem ĐƯỢC PHÉP làm gì (`permissions`) và
    // module nằm ở đâu (`module.apiBase`), nhưng hợp đồng KHÔNG mô tả phải gọi
    // phương thức HTTP nào tới đường dẫn nào. Bảng dưới đây lấp đúng khoảng đó
    // và KHÔNG làm gì hơn.
    //
    // Bảng khoá theo HÀNH ĐỘNG, không theo module. Hai ngoại lệ bên dưới là hệ
    // quả của độ lệch API đã ghi nhận từ Sprint C Phần 1 - chúng quyết định
    // "gọi vào đâu", tuyệt đối không quyết định "có được làm hay không".
    // ==============================================================

    const ACTIONS = {
        restore: {
            key: 'restore',
            label: 'Restore',
            permission: 'canRestore',
            method: 'PATCH',
            suffix: '/restore',
            // Membership Plan dựng route bằng POST trong khi mọi module khác
            // dùng PATCH (độ lệch đã ghi nhận ở Sprint C Phần 1).
            methodByEntity: { membership_plan: 'POST' },
            danger: false,
            confirm: null
        },
        archive: {
            key: 'archive',
            label: 'Archive',
            permission: 'canArchive',
            method: 'POST',
            suffix: '/archive',
            /**
             * Chỉ Membership Plan có route lưu trữ cho MỘT mục.
             *
             * FAQ khai báo canArchive nhưng đường duy nhất tới nó là endpoint
             * hàng loạt (thuộc Sprint sau), còn `PATCH /faq/:id/status` chỉ đổi
             * trạng thái NGHIỆP VỤ chứ không chạm trục vòng đời - đã kiểm chứng.
             * Nên nút vẫn hiện (quyền là thật) nhưng bị vô hiệu kèm lý do, thay
             * vì bấm vào rồi gặp 404.
             */
            singleItemOn: ['membership_plan'],
            unavailableReason: 'This module only exposes Archive through the bulk endpoint.',
            danger: false,
            confirm: null
        },
        purge: {
            key: 'purge',
            label: 'Purge',
            permission: 'canPurge',
            method: 'DELETE',
            suffix: '/purge',
            danger: true,
            confirm: {
                title: 'Permanently delete this item?',
                lead: 'This removes the row from the database. It cannot be undone and no restore is possible afterwards.',
                confirmLabel: 'Purge permanently'
            }
        }
    };

    /**
     * Hành động này có gọi được cho mục này không.
     * Trả về { allowed, callable, reason, method, url }.
     */
    function resolveAction(item, actionKey) {
        const action = ACTIONS[actionKey];
        if (!action) return { allowed: false, callable: false, reason: 'Unknown action.' };

        const allowed = !!(item.permissions && item.permissions[action.permission]);
        if (!allowed) return { allowed: false, callable: false, reason: null };

        const base = item.module && item.module.apiBase;
        if (!base) {
            return { allowed: true, callable: false, reason: 'This module has no API base declared.' };
        }
        if (action.singleItemOn && !action.singleItemOn.includes(item.entityType)) {
            return { allowed: true, callable: false, reason: action.unavailableReason };
        }

        const method = (action.methodByEntity && action.methodByEntity[item.entityType])
            || action.method;

        return {
            allowed: true,
            callable: true,
            reason: null,
            method,
            url: `${base}/${encodeURIComponent(item.id)}${action.suffix}`
        };
    }

    /** Danh sách hành động để vẽ nút, theo thứ tự cố định. */
    function actionsFor(item) {
        return ['restore', 'archive', 'purge']
            .map(key => ({ ...ACTIONS[key], resolved: resolveAction(item, key) }))
            .filter(a => a.resolved.allowed);
    }

    // Lỗi, hộp thoại xác nhận và dải thông báo kết quả (describeError, request,
    // confirmAction, notice) không có gì riêng của Moderation - đã chuyển sang
    // lifecycle-ui.js (mục "Core" ở đầu tệp) và được dùng lại nguyên vẹn ở đây.

    window.ModerationUI = {
        esc, humanise, stamp, num,
        stateBadge, chip, emptyState,
        ACTIONS, resolveAction, actionsFor,
        describeError, request,
        confirmAction, notice
    };
})(window);
