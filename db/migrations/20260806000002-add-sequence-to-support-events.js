'use strict';

/**
 * Sprint 7, Phần 4 - thứ tự lịch sử phải TUYỆT ĐỐI, không chỉ "gần đúng".
 *
 * VẤN ĐỀ ĐÃ QUAN SÁT ĐƯỢC: created_at là DATETIME, chỉ chính xác tới GIÂY. Một
 * lượt admin trả lời sinh ra ba sự kiện liên tiếp (replied -> notified, rồi lần
 * trả lời sau nữa) và tất cả rơi vào cùng một giây, nên `ORDER BY created_at`
 * hoà nhau và MySQL được tự do trả về theo thứ tự bất kỳ. Kết quả thực đo:
 * Reply History hiện câu trả lời THỨ HAI ở vị trí số 1, và status_changed nhảy
 * xuống sau một sự kiện xảy ra muộn hơn nó.
 *
 * Đó là lỗi thật với đề bài, vốn yêu cầu "multiple replies in chronological
 * order".
 *
 * CÁCH SỬA - hai lớp, cố ý dùng cả hai:
 *
 *   1. `seq` AUTO_INCREMENT: khoá sắp xếp CHÍNH. Đây là thứ tự GHI thật sự do
 *      cơ sở dữ liệu cấp, nên không bao giờ hoà và không phụ thuộc đồng hồ.
 *
 *   2. created_at nâng lên DATETIME(3): mốc thời gian HIỂN THỊ nay có mili
 *      giây, nên hai sự kiện cách nhau 10ms không còn hiện cùng một dấu thời
 *      gian trên giao diện.
 *
 * Vì sao không chỉ dùng (created_at, id): `id` là UUID ngẫu nhiên, sắp theo nó
 * cho ra một thứ tự ỔN ĐỊNH nhưng SAI - vẫn không phải thứ tự xảy ra.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Nâng độ chính xác của mốc thời gian trước, để các dòng đã có cũng được
    // giữ nguyên giá trị (MySQL đệm .000 cho dữ liệu cũ).
    await queryInterface.sequelize.query(
      'ALTER TABLE support_events MODIFY created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)'
    );

    /**
     * AUTO_INCREMENT bắt buộc phải là một KHOÁ trong MySQL, nhưng bảng này đã có
     * khoá chính là `id`. Vì vậy thêm `seq` kèm UNIQUE KEY ngay trong cùng một
     * câu lệnh - tách làm hai bước sẽ lỗi "there can be only one auto column".
     */
    await queryInterface.sequelize.query(
      'ALTER TABLE support_events '
      + 'ADD COLUMN seq BIGINT NOT NULL AUTO_INCREMENT, '
      + 'ADD UNIQUE KEY uq_support_events_seq (seq)'
    );

    /**
     * ĐÁNH SỐ LẠI cho những dòng đã tồn tại.
     *
     * Bước này BẮT BUỘC và dễ bị bỏ sót: khi thêm một cột AUTO_INCREMENT, MySQL
     * cấp giá trị theo thứ tự QUÉT BẢNG (thực tế là theo khoá chính), mà khoá
     * chính ở đây là UUID ngẫu nhiên. Không có bước này thì các dòng cũ nhận một
     * thứ tự ổn định nhưng VÔ NGHĨA - đã đo được: timeline của phiếu cũ hiện
     * 'replied' trước cả 'submitted'.
     *
     * Đánh lại theo created_at (mốc thời gian thật). Những dòng trùng giây vẫn
     * không thể khôi phục đúng thứ tự - dữ liệu để phân biệt chúng chưa từng
     * được ghi - nhưng mọi thứ cách nhau từ một giây trở lên sẽ đúng, và từ đây
     * về sau `seq` do MySQL cấp lúc INSERT nên luôn chính xác tuyệt đối.
     */
    // Đánh số lại phải làm HAI BƯỚC vì `seq` có ràng buộc UNIQUE: gán thẳng
    // 1, 2, 3... lên bảng đang chứa đúng những giá trị đó sẽ đụng khoá ngay ở
    // dòng đầu tiên (đã gặp: ER_DUP_ENTRY cho seq = 1).
    //
    // Bước 1 - dời toàn bộ dải hiện có ra xa. ORDER BY seq DESC để dòng lớn
    // nhất được cộng trước, nên trong lúc dời cũng không có hai dòng nào trùng.
    await queryInterface.sequelize.query(`
      UPDATE support_events
      SET seq = seq + 1000000
      ORDER BY seq DESC
    `);

    // Bước 2 - nay dải 1..n đã trống, đánh số theo đúng thứ tự thời gian.
    await queryInterface.sequelize.query('SET @row = 0');
    await queryInterface.sequelize.query(`
      UPDATE support_events
      SET seq = (@row := @row + 1)
      ORDER BY created_at ASC, id ASC
    `);
    // Con trỏ AUTO_INCREMENT phải nhảy qua dải vừa dùng, nếu không lần INSERT
    // kế tiếp sẽ đụng khoá UNIQUE.
    await queryInterface.sequelize.query(
      'ALTER TABLE support_events AUTO_INCREMENT = 1000000'
    );

    // Lối đọc chính (lịch sử của MỘT phiếu) nay sắp theo seq, nên chỉ mục phải
    // phản ánh đúng điều đó - nếu không mỗi lần mở timeline sẽ là một filesort.
    await queryInterface.addIndex('support_events', ['ticket_type', 'ticket_id', 'seq'], {
      name: 'idx_support_events_ticket_seq'
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('support_events', 'idx_support_events_ticket_seq').catch(() => {});
    // Bỏ AUTO_INCREMENT trước khi bỏ cột, nếu không MySQL từ chối xoá cột đang
    // là auto column.
    await queryInterface.sequelize.query(
      'ALTER TABLE support_events MODIFY seq BIGINT NOT NULL'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE support_events DROP INDEX uq_support_events_seq, DROP COLUMN seq'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE support_events MODIFY created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP'
    );
  }
};
