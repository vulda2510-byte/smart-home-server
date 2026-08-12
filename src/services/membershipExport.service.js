// src/services/membershipExport.service.js
//
// EXPORT ENGINE của Membership Admin Center (Sprint 10 Part 2) - CSV và XLSX.
//
// ------------------------------------------------------------------------
// LUÔN GHI THEO DÒNG CHẢY (streaming), KHÔNG BAO GIỜ NẠP CẢ TẬP DỮ LIỆU.
//
//   repository.streamSubscriptionsForExport()   ->  từng lô 500 dòng
//        -> map thành dòng export                ->  ghi thẳng xuống response
//
// Bộ nhớ chỉ giữ đúng một lô tại một thời điểm, nên xuất 100 dòng hay 500.000
// dòng đều dùng lượng RAM như nhau.
// ------------------------------------------------------------------------
//
// File xuất ra TÔN TRỌNG đúng những gì admin đang thấy trên bảng: search, bộ
// lọc (trạng thái/gói/chu kỳ), khoảng ngày và thứ tự sắp xếp - vì nó dùng lại
// nguyên vẹn buildAdminWhere/adminOrders/adminIncludesFor của bảng đó, không
// dựng bộ lọc song song thứ hai.
//
// KHÔNG có chỉ số SaaS nào ở đây: export là dữ liệu vận hành thô. MRR/ARR/
// Churn... thuộc về MembershipAnalyticsService.

const ExcelJS = require('exceljs');
const membershipRepository = require('../repositories/membership.repository');
const membershipService = require('./membership.service');

/** Số dòng mỗi lô đọc từ DB. Đủ lớn để ít vòng truy vấn, đủ nhỏ để nhẹ bộ nhớ. */
const BATCH_SIZE = 500;

class MembershipExportService {
    /**
     * Các cột của file xuất ra - khai báo MỘT LẦN, dùng cho cả CSV lẫn XLSX nên
     * hai định dạng không bao giờ lệch cột nhau.
     */
    get columns() {
        return [
            { key: 'transactionId', header: 'Transaction ID', width: 30 },
            { key: 'subscriptionId', header: 'Subscription ID', width: 16 },
            { key: 'userId', header: 'User ID', width: 12 },
            { key: 'username', header: 'Username', width: 20 },
            { key: 'email', header: 'Email', width: 28 },
            { key: 'membershipPlan', header: 'Membership Plan', width: 18 },
            { key: 'billingCycle', header: 'Billing Cycle', width: 14 },
            { key: 'amount', header: 'Amount', width: 12 },
            { key: 'currency', header: 'Currency', width: 10 },
            { key: 'status', header: 'Status', width: 12 },
            { key: 'paymentMethod', header: 'Payment Method', width: 16 },
            { key: 'invoice', header: 'Invoice', width: 30 },
            { key: 'startDate', header: 'Start Date', width: 20 },
            { key: 'expirationDate', header: 'Expiration Date', width: 20 },
            { key: 'renewalDate', header: 'Renewal Date', width: 20 },
            { key: 'createdAt', header: 'Created At', width: 20 },
            { key: 'updatedAt', header: 'Updated At', width: 20 }
        ];
    }

    get formats() {
        return ['csv', 'xlsx'];
    }

    /**
     * Kiểm quyền TRƯỚC khi controller đặt header tải file.
     *
     * Quan trọng: một khi header Content-Disposition đã gửi đi thì không thể
     * đổi sang JSON lỗi 403 được nữa - nên chặn phải xảy ra trước byte đầu tiên.
     * Vẫn dùng lại đúng assertIsAdmin của phần vận hành, không có luật riêng.
     */
    assertCanExport(access) {
        membershipService.assertIsAdmin(access);
    }

    contentType(format) {
        return format === 'xlsx'
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'text/csv; charset=utf-8';
    }

    fileName(format) {
        const stamp = new Date().toISOString().slice(0, 10);
        return `membership-subscriptions-${stamp}.${format === 'xlsx' ? 'xlsx' : 'csv'}`;
    }

    /** Ngày giờ dạng ISO - ổn định khi mở lại bằng Excel/Sheets ở mọi múi giờ. */
    formatDate(value) {
        if (!value) return '';
        const d = value instanceof Date ? value : new Date(value);
        return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 19).replace('T', ' ');
    }

    /**
     * Một dòng subscription -> một dòng trong file.
     *
     * Dùng lại presentSubscriptionAdmin() cho phần đã có sẵn (tên gói, nhãn chu
     * kỳ, nhãn trạng thái, số tiền...) để file xuất ra khớp từng chữ với bảng
     * trên màn hình; chỉ các cột thuần thanh toán mới đọc thêm từ dòng gốc.
     *
     * Ghi chú về ba cột không có sẵn nguyên vẹn trong dữ liệu hiện tại:
     * - Transaction ID: mã payment_intent của Stripe (định danh THẬT của một
     *   lần thu tiền). Thao tác do admin tạo không có mã này nên để trống.
     * - Payment Method: hệ thống chưa lưu loại thẻ/ví. Suy ra từ nguồn phát
     *   sinh: có phiên Stripe = 'stripe', ngược lại là thao tác tay của admin.
     *   KHÔNG bịa ra "Visa/Mastercard" cho dữ liệu không tồn tại.
     * - Invoice: dùng mã phiên thanh toán Stripe - chứng từ duy nhất đang có.
     */
    presentExportRow(row) {
        const view = membershipService.presentSubscriptionAdmin(row);
        const plain = membershipService.plain(row);
        const isStripe = !!plain.stripe_session_id;

        return {
            transactionId: plain.stripe_payment_intent_id || '',
            subscriptionId: view.id,
            userId: view.userId,
            username: view.username || '',
            email: view.email || '',
            membershipPlan: view.planName,
            // Giá trị gốc ('monthly'/'yearly'...) chứ không phải nhãn rút gọn
            // trên giao diện ('month'/'year') - file xuất ra phải khớp với giá
            // trị dùng để lọc, để lọc lại từ file luôn ra đúng tập dòng đó.
            billingCycle: view.billingCycle || '',
            amount: view.amountPaid === null ? '' : view.amountPaid,
            currency: (view.currency || '').toUpperCase(),
            status: view.statusLabel,
            paymentMethod: isStripe ? 'stripe' : 'admin_manual',
            invoice: plain.stripe_session_id || '',
            startDate: this.formatDate(view.startDate),
            expirationDate: this.formatDate(view.endDate),
            // Dòng gia hạn: chính thời điểm nó được tạo là ngày gia hạn. Dòng
            // mua mới thì chưa có lần gia hạn nào nên để trống.
            renewalDate: view.isRenewal ? this.formatDate(view.createdAt) : '',
            createdAt: this.formatDate(view.createdAt),
            updatedAt: this.formatDate(view.updatedAt)
        };
    }

    /** Bọc một ô CSV: nhân đôi dấu nháy và bao ngoặc khi có ký tự đặc biệt. */
    csvCell(value) {
        const text = value === null || value === undefined ? '' : String(value);
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }

    /**
     * Xuất CSV theo dòng chảy.
     *
     * Có BOM UTF-8 ở đầu file để Excel trên Windows đọc đúng tiếng Việt có dấu
     * (không có BOM, Excel đoán sai bảng mã và hiện ra ký tự vỡ).
     */
    async streamCsv(filters, access, writable) {
        membershipService.assertIsAdmin(access);

        const columns = this.columns;
        writable.write('﻿');
        writable.write(`${columns.map(c => this.csvCell(c.header)).join(',')}\r\n`);

        let exported = 0;
        for await (const batch of membershipRepository.streamSubscriptionsForExport(filters, BATCH_SIZE)) {
            let chunk = '';
            for (const row of batch) {
                const data = this.presentExportRow(row);
                chunk += `${columns.map(c => this.csvCell(data[c.key])).join(',')}\r\n`;
                exported += 1;
            }
            // Chờ khi bộ đệm đầy (backpressure) - không đẩy nhanh hơn tốc độ
            // mạng gửi đi, nếu không dữ liệu sẽ dồn ứ trong RAM đúng thứ mà
            // streaming muốn tránh.
            if (!writable.write(chunk)) {
                await new Promise(resolve => writable.once('drain', resolve));
            }
        }

        writable.end();
        return { exported };
    }

    /**
     * Xuất XLSX bằng WorkbookWriter của exceljs - chế độ ghi theo dòng chảy:
     * mỗi dòng được commit() và giải phóng ngay, workbook không giữ lại toàn bộ
     * bảng tính trong bộ nhớ.
     */
    async streamXlsx(filters, access, writable) {
        membershipService.assertIsAdmin(access);

        const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
            stream: writable,
            useStyles: true,
            useSharedStrings: false
        });
        const sheet = workbook.addWorksheet('Subscriptions');
        sheet.columns = this.columns.map(c => ({ header: c.header, key: c.key, width: c.width }));
        sheet.getRow(1).font = { bold: true };

        let exported = 0;
        for await (const batch of membershipRepository.streamSubscriptionsForExport(filters, BATCH_SIZE)) {
            for (const row of batch) {
                sheet.addRow(this.presentExportRow(row)).commit();
                exported += 1;
            }
        }

        await sheet.commit();
        await workbook.commit();
        return { exported };
    }

    /** Điểm vào duy nhất - controller không cần biết định dạng nào ghi kiểu gì. */
    async stream(format, filters, access, writable) {
        return format === 'xlsx'
            ? this.streamXlsx(filters, access, writable)
            : this.streamCsv(filters, access, writable);
    }
}

module.exports = new MembershipExportService();
