// public/js/contact.js
// Support Center > Contact - biểu mẫu công khai.
//
// Script này chỉ THU THẬP và GỬI. Mọi quy tắc (khách phải qua thử thách, hạn mức
// mỗi ngày, độ dài tối thiểu) đều do server quyết định - kiểm ở đây chỉ để người
// dùng biết sớm, không phải để thay thế kiểm tra phía server.

(function () {
    'use strict';

    const form = document.getElementById('contactForm');
    if (!form) return;

    const result = document.getElementById('ctResult');
    const submitBtn = document.getElementById('ctSubmit');
    const successCard = document.getElementById('ctSuccess');
    const ticketOut = document.getElementById('ctTicket');

    // Chỉ có với khách - thành viên không thấy khối chống spam.
    const captchaGroup = document.getElementById('ctCaptchaGroup');
    const captchaQuestion = document.getElementById('ctCaptchaQuestion');
    const captchaToken = document.getElementById('ctCaptchaToken');
    const captchaAnswer = document.getElementById('ctCaptchaAnswer');
    const captchaRefresh = document.getElementById('ctCaptchaRefresh');

    // ---------------------------------------------------------------
    // Ngữ cảnh trang gửi
    // ---------------------------------------------------------------
    // Nếu người dùng bấm "Contact Support" từ một trang công thức / mẹo / cuộc
    // thi, đường dẫn đó đi kèm để admin lần được lỗi. Suy từ ?sourceType= và
    // document.referrer, không đoán bừa.
    (function fillContext() {
        const params = new URLSearchParams(window.location.search);
        document.getElementById('ctSourceType').value = params.get('sourceType') || '';
        document.getElementById('ctSourceId').value = params.get('sourceId') || '';
        // Trang người dùng ĐANG nói tới là trang họ vừa rời, không phải trang này.
        document.getElementById('ctPageUrl').value = document.referrer || window.location.href;
    })();

    // Cho phép mở sẵn một chủ đề qua ?topic=billing - dùng cho các liên kết
    // "Contact us about billing" ở nơi khác trong site. Giá trị lạ bị bỏ qua vì
    // <select> chỉ nhận option đang có.
    (function preselectTopic() {
        const topic = new URLSearchParams(window.location.search).get('topic');
        if (!topic) return;
        const select = document.getElementById('ctCategory');
        if (select.querySelector(`option[value="${CSS.escape(topic)}"]`)) select.value = topic;
    })();

    // ---------------------------------------------------------------
    // Thử thách chống spam
    // ---------------------------------------------------------------
    async function loadCaptcha() {
        if (!captchaGroup) return;
        captchaQuestion.textContent = 'Loading…';
        try {
            const res = await fetch('/api/v1/contact/captcha');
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

        const subject = document.getElementById('ctSubject').value.trim();
        if (subject.length < 3) {
            show('Please enter a subject of at least 3 characters.', true);
            return;
        }

        const payload = {
            subject,
            category: document.getElementById('ctCategory').value,
            message: document.getElementById('ctMessage').value.trim(),
            sourceType: document.getElementById('ctSourceType').value || undefined,
            sourceId: document.getElementById('ctSourceId').value || undefined,
            pageUrl: document.getElementById('ctPageUrl').value || undefined
        };

        // Khối liên hệ chỉ tồn tại với khách. Thành viên KHÔNG gửi guest_* -
        // server cũng bỏ qua nếu có.
        const nameInput = document.getElementById('ctName');
        if (nameInput) {
            payload.guestName = nameInput.value.trim();
            payload.guestEmail = document.getElementById('ctEmail').value.trim();
            const phone = document.getElementById('ctPhone').value.trim();
            if (phone) payload.guestPhone = phone;
            payload.captchaToken = captchaToken.value;
            payload.captchaAnswer = captchaAnswer.value.trim();
            payload.website = document.getElementById('ctWebsite').value;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending…';

        try {
            const res = await fetch('/api/v1/contact', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();

            if (!res.ok || !data.success) {
                show(data.message || 'Your request could not be sent.', true);
                // Mỗi thử thách chỉ dùng được một lần - gửi hỏng thì phải lấy câu
                // mới, nếu không lần thử lại luôn báo sai.
                loadCaptcha();
                return;
            }

            ticketOut.textContent = data.data.ticketNumber;
            form.hidden = true;
            successCard.hidden = false;
            successCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (_) {
            show('Your request could not be sent. Please try again.', true);
            loadCaptcha();
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Send Request';
        }
    });
})();
