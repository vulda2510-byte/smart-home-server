// public/js/faq.js
// Help Center công khai (/faq).
//
// Tìm kiếm, lọc và phân trang đã do SERVER xử lý (form GET), và accordion là
// <details> của trình duyệt - cả ba hoạt động khi JavaScript bị chặn. Script này
// chỉ lo biểu mẫu đặt câu hỏi, thứ bắt buộc phải gọi API.

(function () {
    'use strict';

    const form = document.getElementById('faqAskForm');
    if (!form) return;

    const result = document.getElementById('askResult');
    const submitBtn = document.getElementById('askSubmit');
    const successBox = document.getElementById('askSuccess');
    const successText = document.getElementById('askSuccessText');
    const askAnother = document.getElementById('askAnother');

    // Chỉ có với khách - thành viên không thấy khối chống spam.
    const captchaGroup = document.getElementById('askCaptchaGroup');
    const captchaQuestion = document.getElementById('askCaptchaQuestion');
    const captchaToken = document.getElementById('askCaptchaToken');
    const captchaAnswer = document.getElementById('askCaptchaAnswer');
    const captchaRefresh = document.getElementById('askCaptchaRefresh');

    // ---------------------------------------------------------------
    // Thử thách chống spam
    // ---------------------------------------------------------------
    async function loadCaptcha() {
        if (!captchaGroup) return;
        captchaQuestion.textContent = 'Loading…';
        try {
            const res = await fetch('/api/v1/faq/questions/captcha');
            const data = await res.json();
            if (!res.ok || !data.success) throw new Error('failed');
            captchaQuestion.textContent = data.data.question;
            captchaToken.value = data.data.token;
            captchaAnswer.value = '';
        } catch (_) {
            captchaQuestion.textContent = 'Could not load the check. Please refresh the page.';
        }
    }

    if (captchaRefresh) captchaRefresh.addEventListener('click', loadCaptcha);
    loadCaptcha();

    // ---------------------------------------------------------------
    // Gửi câu hỏi
    // ---------------------------------------------------------------
    function show(message, isError) {
        result.textContent = message;
        result.className = `form-feedback ${isError ? 'is-error' : 'is-success'}`;
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        show('', false);

        const title = document.getElementById('askTitle').value.trim();
        if (title.length < 5) {
            show('Please enter a question title of at least 5 characters.', true);
            return;
        }

        const payload = {
            title,
            category: document.getElementById('askCategory').value,
            question: document.getElementById('askQuestion').value.trim()
        };

        // Khối liên hệ chỉ tồn tại với khách. Thành viên KHÔNG gửi guest_* -
        // server cũng bỏ qua nếu có.
        const nameInput = document.getElementById('askName');
        if (nameInput) {
            payload.guestName = nameInput.value.trim();
            payload.guestEmail = document.getElementById('askEmail').value.trim();
            payload.captchaToken = captchaToken.value;
            payload.captchaAnswer = captchaAnswer.value.trim();
            payload.website = document.getElementById('askWebsite').value;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending…';

        try {
            const res = await fetch('/api/v1/faq/questions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();

            if (!res.ok || !data.success) {
                show(data.message || 'Your question could not be sent.', true);
                // Mỗi thử thách chỉ dùng được một lần - gửi hỏng thì phải lấy câu
                // mới, nếu không lần thử lại luôn báo sai.
                loadCaptcha();
                return;
            }

            /**
             * Nói THẬT khi câu hỏi được gộp vào một nhóm sẵn có.
             *
             * Người gửi vẫn có mã phiếu riêng, nhưng "đã có N người hỏi điều này"
             * là thông tin hữu ích - nó cho biết câu trả lời nhiều khả năng sắp
             * xuất hiện, thay vì để họ tưởng câu hỏi rơi vào hư không.
             */
            const d = data.data;
            successText.textContent = d.isDuplicate
                ? `Others have asked this too — your question joined an existing topic, `
                    + `now asked ${d.timesAsked} times. Your ticket number is ${d.ticketNumber}.`
                : `Your ticket number is ${d.ticketNumber}. We review every question before `
                    + `it appears in the Help Center.`;

            form.hidden = true;
            successBox.hidden = false;
            successBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (_) {
            show('Your question could not be sent. Please try again.', true);
            loadCaptcha();
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Submit question';
        }
    });

    // Hỏi tiếp: dọn sạch biểu mẫu và lấy thử thách mới thay vì tải lại cả trang.
    if (askAnother) {
        askAnother.addEventListener('click', () => {
            form.reset();
            form.hidden = false;
            successBox.hidden = true;
            show('', false);
            loadCaptcha();
            form.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
    }
})();
