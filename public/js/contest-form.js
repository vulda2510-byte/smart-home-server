// public/js/contest-form.js
// Form Tạo / Sửa cuộc thi. Cấu trúc bám đúng tip-form.js: kiểm tra tại chỗ
// trước khi gửi, gửi JSON tới API, và để server là nơi quyết định quyền.

document.addEventListener('DOMContentLoaded', () => {
    const page = document.querySelector('.contest-form-page');
    if (!page) return;

    const form = document.getElementById('contestForm');
    const alertBox = document.getElementById('contestFormAlert');
    const submitBtn = document.getElementById('submitContestBtn');
    const deleteBtn = document.getElementById('deleteContestBtn');

    const mode = page.dataset.mode;
    const contestId = page.dataset.contestId;

    const titleInput = document.getElementById('fieldContestTitle');
    const startInput = document.getElementById('fieldContestStart');
    const endInput = document.getElementById('fieldContestEnd');
    const thumbnailInput = document.getElementById('fieldContestThumbnail');
    const fileInput = document.getElementById('fieldContestImageFile');
    const uploadStatus = document.getElementById('contestUploadStatus');
    const preview = document.getElementById('contestImagePreview');

    // ---------- Thông báo ----------

    function showAlert(message, isError = true) {
        if (!alertBox) return;
        alertBox.hidden = false;
        alertBox.className = `card p-20 mt-30 text-center ${isError ? 'text-danger' : 'text-muted'}`;
        alertBox.textContent = message;
        alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function showProblems(problems) {
        if (!alertBox) return;
        alertBox.hidden = false;
        alertBox.className = 'card p-20 mt-30 text-danger';
        alertBox.innerHTML = `<strong>Please fix the following:</strong>
            <ul class="form-error-list mt-10">${problems.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`;
        alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function clearFieldErrors() {
        form.querySelectorAll('.field-error').forEach(el => el.remove());
        form.querySelectorAll('.is-invalid').forEach(el => {
            el.classList.remove('is-invalid');
            el.removeAttribute('aria-invalid');
        });
    }

    function markInvalid(input, message) {
        input.classList.add('is-invalid');
        input.setAttribute('aria-invalid', 'true');
        const note = document.createElement('span');
        note.className = 'field-error';
        note.textContent = message;
        input.insertAdjacentElement('afterend', note);
    }

    // Xoá dấu lỗi ngay khi người dùng bắt đầu sửa ô đó.
    [titleInput, startInput, endInput].forEach(input => {
        input?.addEventListener('input', () => {
            if (!input.classList.contains('is-invalid')) return;
            input.classList.remove('is-invalid');
            input.removeAttribute('aria-invalid');
            if (input.nextElementSibling?.classList.contains('field-error')) {
                input.nextElementSibling.remove();
            }
        });
    });

    // ---------- Ảnh ----------

    function setUploadStatus(message, kind = '') {
        if (!uploadStatus) return;
        uploadStatus.textContent = message;
        uploadStatus.className = `tip-upload-status${kind ? ` is-${kind}` : ''}`;
    }

    // Khung xem trước luôn giữ kích thước; không bao giờ render <img> với src rỗng.
    function refreshPreview() {
        if (!preview) return;
        const url = thumbnailInput.value.trim();
        preview.innerHTML = '';

        if (!url) {
            const span = document.createElement('span');
            span.className = 'media-fallback';
            span.setAttribute('aria-label', 'No image selected');
            span.textContent = '🏆';
            preview.appendChild(span);
            return;
        }

        const img = document.createElement('img');
        img.alt = 'Contest image preview';
        img.dataset.fallbackIcon = '🏆';
        img.dataset.fallbackClass = 'media-fallback';
        img.src = url;
        preview.appendChild(img);
    }

    thumbnailInput?.addEventListener('input', () => {
        setUploadStatus('');
        refreshPreview();
    });

    const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

    fileInput?.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;

        // Kiểm tra tại chỗ để phản hồi ngay; server vẫn kiểm tra lại y hệt.
        if (!file.type.startsWith('image/')) {
            setUploadStatus('That file is not an image. Pick a JPG, PNG, GIF or WebP.', 'error');
            fileInput.value = '';
            return;
        }
        if (file.size > MAX_UPLOAD_BYTES) {
            setUploadStatus(`That image is ${(file.size / 1048576).toFixed(1)} MB — the limit is 5 MB.`, 'error');
            fileInput.value = '';
            return;
        }

        const formData = new FormData();
        formData.append('image', file);

        setUploadStatus('Uploading…', 'busy');
        fileInput.disabled = true;

        try {
            const response = await fetch('/api/v1/contests/image', {
                method: 'POST',
                credentials: 'same-origin',
                body: formData
            });
            const result = await response.json();

            if (response.ok && result.success) {
                thumbnailInput.value = result.url;
                refreshPreview();
                setUploadStatus('Image uploaded — it is saved with the contest.', 'ok');
            } else {
                setUploadStatus(result.message || 'Could not upload the image.', 'error');
            }
        } catch (error) {
            console.error('Error uploading contest image:', error);
            setUploadStatus('Connection error while uploading. Please try again.', 'error');
        } finally {
            fileInput.disabled = false;
        }
    });

    // ---------- Thu thập & gửi ----------

    function collectCategories() {
        return [...document.querySelectorAll('.contest-category-checkbox:checked')].map(cb => cb.value);
    }

    // Ô ngày để trống phải gửi chuỗi rỗng để service quy về NULL.
    function valueOf(id) {
        const el = document.getElementById(id);
        return el ? el.value.trim() : '';
    }

    function buildPayload() {
        const payload = {
            title: titleInput.value.trim(),
            description: valueOf('fieldContestDescription'),
            type: valueOf('fieldContestType') || undefined,
            scale: valueOf('fieldContestScale') || undefined,
            status: valueOf('fieldContestStatus') || undefined,
            publish_status: valueOf('fieldContestPublish') || undefined,
            start_date: startInput.value.trim(),
            end_date: endInput.value.trim(),
            location: valueOf('fieldContestLocation'),
            rules: valueOf('fieldContestRules'),
            prize_details: valueOf('fieldContestPrize'),
            thumbnail_url: thumbnailInput.value.trim(),
            categories: collectCategories()
        };

        // Ô Featured chỉ hiện với admin; server cũng bỏ qua nếu người gửi không
        // phải admin, nên đây thuần tuý là tiện ích giao diện.
        const featuredBox = document.getElementById('fieldContestFeatured');
        if (featuredBox) payload.is_featured = featuredBox.checked;

        Object.keys(payload).forEach(k => payload[k] === undefined && delete payload[k]);
        return payload;
    }

    form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (alertBox) alertBox.hidden = true;
        clearFieldErrors();

        const problems = [];
        let firstInvalid = null;

        if (!titleInput.value.trim()) {
            markInvalid(titleInput, 'Give your contest a title');
            problems.push('Title is required');
            firstInvalid = titleInput;
        }

        // Cùng quy tắc mà service kiểm tra lại ở server.
        if (startInput.value && endInput.value
            && new Date(endInput.value).getTime() < new Date(startInput.value).getTime()) {
            markInvalid(endInput, 'Must be after the start date');
            problems.push('The end date cannot be before the start date');
            firstInvalid = firstInvalid || endInput;
        }

        if (problems.length) {
            showProblems(problems);
            firstInvalid.focus({ preventScroll: true });
            return;
        }

        const url = mode === 'edit' ? `/api/v1/contests/${contestId}` : '/api/v1/contests';
        const method = mode === 'edit' ? 'PUT' : 'POST';

        const originalText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Saving...';

        try {
            const response = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify(buildPayload())
            });
            const result = await response.json();

            if (response.ok && result.success) {
                window.location.href = `/contests/detail/${result.data.id}`;
                return;
            }
            showAlert(result.message || 'Could not save the contest.');
        } catch (error) {
            console.error('Error saving contest:', error);
            showAlert('Connection error. Please try again.');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    });

    // ---------- Xoá ----------
    deleteBtn?.addEventListener('click', async () => {
        if (deleteBtn.disabled) return;
        deleteBtn.disabled = true;
        const confirmed = await window.LifecycleUI.confirmAction({
            title: 'Delete this contest?',
            lead: 'This contest will be moved to Trash and removed from public view.',
            detail: 'Entries already submitted are kept. It is not permanently deleted immediately - an administrator can still restore it afterwards.',
            confirmLabel: 'Delete contest',
            danger: true
        });
        if (!confirmed) { deleteBtn.disabled = false; return; }
        try {
            const response = await fetch(`/api/v1/contests/${contestId}`, {
                method: 'DELETE',
                credentials: 'same-origin'
            });

            if (response.status === 204) {
                window.location.href = '/contests/list';
                return;
            }
            const result = await response.json().catch(() => ({}));
            showAlert(result.message || 'Could not delete the contest.');
        } catch (error) {
            console.error('Error deleting contest:', error);
            showAlert('Connection error. Please try again.');
        }
        deleteBtn.disabled = false;
    });
});
