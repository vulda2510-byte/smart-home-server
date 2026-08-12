// public/js/faq-detail.js
// Trang chi tiết một mục FAQ (/faq/:id) - chỉ lo phần Helpful.
//
// Mọi thứ khác trên trang là HTML tĩnh do server dựng sẵn, nên trang vẫn đọc
// được đầy đủ khi JavaScript bị chặn; chỉ riêng nút đánh giá cần gọi API.

(function () {
    'use strict';

    const box = document.getElementById('faqHelpful');
    if (!box) return;

    const faqId = box.dataset.faqId;
    const yesBtn = document.getElementById('faqHelpfulYes');
    const noBtn = document.getElementById('faqHelpfulNo');
    const yesCount = document.getElementById('faqHelpfulYesCount');
    const noCount = document.getElementById('faqHelpfulNoCount');
    const result = document.getElementById('faqHelpfulResult');

    function show(message, isError) {
        result.textContent = message;
        result.className = `form-feedback ${isError ? 'is-error' : 'is-success'}`;
    }

    /**
     * Tô sáng lựa chọn hiện tại.
     *
     * Trạng thái đọc từ SERVER (data-vote lúc dựng trang, rồi từ phản hồi API),
     * không tự suy từ nút vừa bấm - nếu suy, một lần gọi hỏng sẽ để giao diện nói
     * rằng phiếu đã được ghi trong khi thực tế thì chưa.
     */
    function markChoice(vote) {
        box.dataset.vote = vote || '';
        yesBtn.classList.toggle('is-chosen', vote === 'helpful');
        noBtn.classList.toggle('is-chosen', vote === 'not_helpful');
    }

    async function vote(helpful) {
        yesBtn.disabled = true;
        noBtn.disabled = true;

        try {
            const res = await fetch(`/api/v1/faq/${encodeURIComponent(faqId)}/helpful`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ helpful })
            });
            const data = await res.json();

            if (!res.ok || !data.success) {
                show(data.message || 'We could not record your feedback.', true);
                return;
            }

            // Con số lấy từ phản hồi của server, không tự cộng ở client: đổi ý sẽ
            // vừa cộng một phía vừa trừ phía kia, và tự tính lại ở đây là cách
            // chắc chắn để hai bên lệch nhau.
            yesCount.textContent = data.data.helpfulCount;
            noCount.textContent = data.data.notHelpfulCount;
            markChoice(data.data.yourVote);

            show(helpful
                ? 'Thanks — glad this helped.'
                : 'Thanks for letting us know. We will work on this answer.', false);
        } catch (_) {
            show('We could not record your feedback.', true);
        } finally {
            yesBtn.disabled = false;
            noBtn.disabled = false;
        }
    }

    yesBtn.addEventListener('click', () => vote(true));
    noBtn.addEventListener('click', () => vote(false));
})();
