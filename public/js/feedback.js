// public/js/feedback.js
// Support Center > Feedback - biểu mẫu công khai.
//
// Script này chỉ THU THẬP và GỬI. Mọi quy tắc (khách phải qua thử thách, hạn
// mức mỗi ngày, độ dài tối thiểu) đều do server quyết định - kiểm ở đây chỉ để
// người dùng biết sớm, không phải để thay thế kiểm tra phía server.

(function () {
    'use strict';

    const form = document.getElementById('feedbackForm');
    if (!form) return;

    const result = document.getElementById('fbResult');
    const submitBtn = document.getElementById('fbSubmit');
    const successCard = document.getElementById('fbSuccess');
    const ticketOut = document.getElementById('fbTicket');

    // Chỉ có với khách - thành viên không thấy khối chống spam.
    const captchaGroup = document.getElementById('fbCaptchaGroup');
    const captchaQuestion = document.getElementById('fbCaptchaQuestion');
    const captchaToken = document.getElementById('fbCaptchaToken');
    const captchaAnswer = document.getElementById('fbCaptchaAnswer');
    const captchaRefresh = document.getElementById('fbCaptchaRefresh');

    // ---------------------------------------------------------------
    // Ngữ cảnh trang gửi
    // ---------------------------------------------------------------
    // Nếu người dùng bấm "Send feedback" từ một trang công thức / mẹo / cuộc
    // thi, đường dẫn đó đi kèm để admin lần được lỗi. Suy từ ?from= và
    // document.referrer, không đoán bừa.
    (function fillContext() {
        const params = new URLSearchParams(window.location.search);
        const sourceType = params.get('sourceType') || '';
        const sourceId = params.get('sourceId') || '';
        const referer = document.referrer || '';

        document.getElementById('fbSourceType').value = sourceType;
        document.getElementById('fbSourceId').value = sourceId;
        // Trang người dùng ĐANG nói tới là trang họ vừa rời, không phải trang này.
        document.getElementById('fbPageUrl').value = referer || window.location.href;
    })();

    // ---------------------------------------------------------------
    // Thử thách chống spam
    // ---------------------------------------------------------------
    async function loadCaptcha() {
        if (!captchaGroup) return;
        captchaQuestion.textContent = 'Loading…';
        try {
            const res = await fetch('/api/v1/feedback/captcha');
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
    // Gửi
    // ---------------------------------------------------------------
    function show(message, isError) {
        result.textContent = message;
        result.className = `form-feedback ${isError ? 'is-error' : 'is-success'}`;
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        show('', false);

        const rating = form.querySelector('input[name="rating"]:checked');
        if (!rating) {
            show('Please select a rating before sending.', true);
            return;
        }

        const payload = {
            rating: Number(rating.value),
            category: document.getElementById('fbCategory').value,
            message: document.getElementById('fbMessage').value.trim(),
            sourceType: document.getElementById('fbSourceType').value || undefined,
            sourceId: document.getElementById('fbSourceId').value || undefined,
            pageUrl: document.getElementById('fbPageUrl').value || undefined
        };

        // Khối liên hệ chỉ tồn tại với khách. Thành viên KHÔNG gửi guest_* -
        // server cũng bỏ qua nếu có.
        const nameInput = document.getElementById('fbName');
        if (nameInput) {
            payload.guestName = nameInput.value.trim();
            payload.guestEmail = document.getElementById('fbEmail').value.trim();
            const phone = document.getElementById('fbPhone').value.trim();
            if (phone) payload.guestPhone = phone;
            payload.captchaToken = captchaToken.value;
            payload.captchaAnswer = captchaAnswer.value.trim();
            payload.website = document.getElementById('fbWebsite').value;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending…';

        try {
            const res = await fetch('/api/v1/feedback', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();

            if (!res.ok || !data.success) {
                show(data.message || 'Your feedback could not be sent.', true);
                // Mỗi thử thách chỉ dùng được một lần - gửi hỏng thì phải lấy
                // câu mới, nếu không lần thử lại luôn báo sai.
                loadCaptcha();
                return;
            }

            ticketOut.textContent = data.data.ticketNumber;
            form.hidden = true;
            successCard.hidden = false;
            successCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (_) {
            show('Your feedback could not be sent. Please try again.', true);
            loadCaptcha();
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Send Feedback';
        }
    });
})();
