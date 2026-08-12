// public/js/contest-entry-form.js
// Form Nộp / Sửa bài dự thi. Cấu trúc bám đúng contest-form.js và tip-form.js.

document.addEventListener('DOMContentLoaded', () => {
    const page = document.querySelector('.contest-form-page[data-entry-id], .contest-form-page[data-contest-id]');
    const form = document.getElementById('entryForm');
    if (!page || !form) return;

    const alertBox = document.getElementById('entryFormAlert');
    const submitBtn = document.getElementById('submitEntryBtn');
    const deleteBtn = document.getElementById('deleteEntryBtn');

    const mode = page.dataset.mode;
    const entryId = page.dataset.entryId;
    const contestId = page.dataset.contestId;

    const titleInput = document.getElementById('fieldEntryTitle');
    const contentInput = document.getElementById('fieldEntryContent');
    const imageUrlInput = document.getElementById('fieldEntryImageUrl');
    const fileInput = document.getElementById('fieldEntryImageFile');
    const uploadStatus = document.getElementById('entryUploadStatus');
    const preview = document.getElementById('entryImagePreview');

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

    function markInvalid(input, message) {
        input.classList.add('is-invalid');
        input.setAttribute('aria-invalid', 'true');
        const note = document.createElement('span');
        note.className = 'field-error';
        note.textContent = message;
        input.insertAdjacentElement('afterend', note);
    }

    titleInput?.addEventListener('input', () => {
        if (!titleInput.classList.contains('is-invalid')) return;
        titleInput.classList.remove('is-invalid');
        titleInput.removeAttribute('aria-invalid');
        if (titleInput.nextElementSibling?.classList.contains('field-error')) {
            titleInput.nextElementSibling.remove();
        }
    });

    // ---------- Ảnh ----------

    function setUploadStatus(message, kind = '') {
        if (!uploadStatus) return;
        uploadStatus.textContent = message;
        uploadStatus.className = `tip-upload-status${kind ? ` is-${kind}` : ''}`;
    }

    // Khung xem trước luôn giữ kích thước; không bao giờ render <img> src rỗng.
    function refreshPreview() {
        if (!preview) return;
        const url = imageUrlInput.value.trim();
        preview.innerHTML = '';

        if (!url) {
            const span = document.createElement('span');
            span.className = 'media-fallback';
            span.setAttribute('aria-label', 'No photo selected');
            span.textContent = '🍽️';
            preview.appendChild(span);
            return;
        }

        const img = document.createElement('img');
        img.alt = 'Entry photo preview';
        img.dataset.fallbackIcon = '🍽️';
        img.dataset.fallbackClass = 'media-fallback';
        img.src = url;
        preview.appendChild(img);
    }

    imageUrlInput?.addEventListener('input', () => {
        setUploadStatus('');
        refreshPreview();
    });

    const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

    fileInput?.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;

        // Phản hồi ngay tại chỗ; server vẫn kiểm tra lại y hệt.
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
            const response = await fetch('/api/v1/contest-entries/image', {
                method: 'POST',
                credentials: 'same-origin',
                body: formData
            });
            const result = await response.json();

            if (response.ok && result.success) {
                imageUrlInput.value = result.url;
                refreshPreview();
                setUploadStatus('Photo uploaded — it is saved with your entry.', 'ok');
            } else {
                setUploadStatus(result.message || 'Could not upload the photo.', 'error');
            }
        } catch (error) {
            console.error('Error uploading entry image:', error);
            setUploadStatus('Connection error while uploading. Please try again.', 'error');
        } finally {
            fileInput.disabled = false;
        }
    });

    // ---------- Gửi ----------

    function buildPayload() {
        const payload = {
            title: titleInput.value.trim(),
            content: contentInput.value,
            image_url: imageUrlInput.value.trim()
        };
        return payload;
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (alertBox) alertBox.hidden = true;
        form.querySelectorAll('.field-error').forEach(el => el.remove());
        form.querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));

        if (!titleInput.value.trim()) {
            markInvalid(titleInput, 'Give your entry a title');
            showProblems(['Entry title is required']);
            titleInput.focus({ preventScroll: true });
            return;
        }

        // Tạo mới thì POST vào cuộc thi; sửa thì PUT vào chính bài dự thi.
        const url = mode === 'edit'
            ? `/api/v1/contest-entries/${entryId}`
            : `/api/v1/contests/${contestId}/entries`;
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
                window.location.href = `/contests/entries/detail/${result.data.id}`;
                return;
            }
            showAlert(result.message || 'Could not save your entry.');
        } catch (error) {
            console.error('Error saving entry:', error);
            showAlert('Connection error. Please try again.');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    });

    // ---------- Rút bài ----------
    deleteBtn?.addEventListener('click', async () => {
        if (deleteBtn.disabled) return;
        deleteBtn.disabled = true;
        const confirmed = await window.LifecycleUI.confirmAction({
            title: 'Withdraw this entry?',
            lead: 'This entry will be moved to Trash and removed from the contest.',
            detail: 'It is not permanently deleted immediately - it can still be restored afterwards.',
            confirmLabel: 'Withdraw entry',
            danger: true
        });
        if (!confirmed) { deleteBtn.disabled = false; return; }
        try {
            const response = await fetch(`/api/v1/contest-entries/${entryId}`, {
                method: 'DELETE',
                credentials: 'same-origin'
            });

            if (response.status === 204) {
                window.location.href = '/profile/contest-entries';
                return;
            }
            const result = await response.json().catch(() => ({}));
            showAlert(result.message || 'Could not withdraw the entry.');
        } catch (error) {
            console.error('Error deleting entry:', error);
            showAlert('Connection error. Please try again.');
        }
        deleteBtn.disabled = false;
    });
});
