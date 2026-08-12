'use strict';

const { SupportLifecycleAdapter } = require('./supportLifecycle.adapter');
const { LifecycleDecision } = require('./lifecycleAdapter');
const faqQuestionRepository = require('../repositories/faqQuestion.repository');

/**
 * FAQ QUESTION LIFECYCLE ADAPTER (Epic 1, Sprint B Phần 3.4).
 *
 * Kế thừa toàn bộ hình dạng vòng đời của phiếu hỗ trợ (kể cả lệnh cấm xoá vĩnh
 * viễn) và bổ sung HAI quy tắc chỉ Question Queue mới có.
 */
class FaqQuestionLifecycleAdapter extends SupportLifecycleAdapter {
  constructor() {
    super('faq_question', faqQuestionRepository, 'Question');
  }

  async beforeDelete(entity, context) {
    const base = await super.beforeDelete(entity, context);
    if (!base.allow) return base;

    /**
     * 1. KHÔNG xoá câu hỏi ĐẠI DIỆN của một nhóm trùng.
     *
     * Phát hiện trùng gom các câu hỏi cùng nội dung về một dòng đại diện:
     * dòng con mang duplicate_of = id của đại diện, và bộ đếm times_asked chỉ
     * nằm ở đại diện. Xoá đại diện đi thì cả nhóm mất điểm neo - các dòng con
     * trỏ vào một id không còn đọc được, và số lần được hỏi biến mất, tức là
     * ngưỡng tạo FAQ tự động sẽ không bao giờ đúng nữa.
     */
    const duplicates = await faqQuestionRepository.countDuplicatesOf(entity.id);
    if (duplicates > 0) {
      return LifecycleDecision.deny(
        `${duplicates} duplicate question(s) are grouped under this one. Merge or `
        + 'reassign them before deleting it.',
        'duplicate_group_parent'
      );
    }

    /**
     * 2. Câu hỏi đã trở thành FAQ thì VẪN xoá được, nhưng phải ghi lại.
     *
     * Liên kết hai chiều (faqs.source_question_id <-> faq_questions.converted_faq_id)
     * không đứt khi câu hỏi vào Thùng rác: dòng vẫn nằm trong bảng, và phía FAQ
     * đọc bằng câu lệnh không lọc paranoid. Đây cũng là lý do adapter của FAQ
     * chặn xoá vĩnh viễn một mục FAQ còn được câu hỏi trỏ tới - hai đầu bảo vệ
     * lẫn nhau.
     */
    context.metadata = {
      ...(context.metadata || {}),
      timesAsked: entity.times_asked,
      convertedFaqId: entity.converted_faq_id || null,
      isDuplicateOf: entity.duplicate_of || null
    };
    return LifecycleDecision.allow();
  }
}

module.exports = new FaqQuestionLifecycleAdapter();
