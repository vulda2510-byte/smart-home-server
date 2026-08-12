// public/js/tip-form.js
// Form Tạo / Sửa Tip. Cấu trúc bám đúng recipe-form.js: kiểm tra tại chỗ trước
// khi gửi, gửi JSON tới API, và để server là nơi quyết định quyền.

document.addEventListener('DOMContentLoaded', () => {
    const page = document.querySelector('.tip-form-page');
    if (!page) return;

    const form = document.getElementById('tipForm');
    const alertBox = document.getElementById('tipFormAlert');
    const submitBtn = document.getElementById('submitTipBtn');
    const deleteBtn = document.getElementById('deleteTipFormBtn');

    const mode = page.dataset.mode;
    const tipId = page.dataset.tipId;

    const titleInput = document.getElementById('fieldTipTitle');
    const contentInput = document.getElementById('fieldTipContent');
    const thumbnailInput = document.getElementById('fieldTipThumbnail');
    const fileInput = document.getElementById('fieldTipImageFile');
    const uploadStatus = document.getElementById('tipUploadStatus');
    const preview = document.getElementById('tipImagePreview');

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
        form.querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
    }

    function markInvalid(input, message) {
        input.classList.add('is-invalid');
        input.setAttribute('aria-invalid', 'true');
        const note = document.createElement('span');
        note.className = 'field-error';
        note.textContent = message;
        input.insertAdjacentElement('afterend', note);
    }

    // Xoá dấu lỗi ngay khi người dùng bắt đầu sửa ô đó, thay vì bắt họ nhìn
    // thông báo đỏ cho tới lần bấm Lưu tiếp theo.
    [titleInput, contentInput].forEach(input => {
        input?.addEventListener('input', () => {
            if (!input.classList.contains('is-invalid')) return;
            input.classList.remove('is-invalid');
            input.removeAttribute('aria-invalid');
            input.nextElementSibling?.classList.contains('field-error')
                && input.nextElementSibling.remove();
        });
    });

    // ---------- Đếm ký tự ----------

    const charCount = document.getElementById('tipCharCount');
    const CONTENT_MAX = 20000;

    function refreshCharCount() {
        if (!charCount) return;
        const used = contentInput.value.length;
        charCount.textContent = used ? `${used.toLocaleString()} / ${CONTENT_MAX.toLocaleString()}` : '';
        charCount.classList.toggle('is-near-limit', used > CONTENT_MAX * 0.9);
    }

    contentInput?.addEventListener('input', refreshCharCount);
    refreshCharCount();

    // ---------- Ảnh ----------

    function setUploadStatus(message, kind = '') {
        if (!uploadStatus) return;
        uploadStatus.textContent = message;
        uploadStatus.className = `tip-upload-status${kind ? ` is-${kind}` : ''}`;
    }

    /**
     * Vẽ lại khung xem trước.
     *
     * Khung LUÔN tồn tại và giữ nguyên kích thước; chỉ phần bên trong đổi giữa
     * <img> và ô giữ chỗ. Không bao giờ render <img src=""> - src rỗng khiến
     * trình duyệt tải lại chính trang hiện tại và báo lỗi ra console.
     */
    function refreshPreview() {
        if (!preview) return;
        const url = thumbnailInput.value.trim();

        if (!url) {
            preview.innerHTML = '';
            const span = document.createElement('span');
            span.className = 'media-fallback';
            span.setAttribute('aria-label', 'No image selected');
            span.textContent = '💡';
            preview.appendChild(span);
            return;
        }

        preview.innerHTML = '';
        const img = document.createElement('img');
        img.alt = 'Tip image preview';
        // dom-utils.js bắt lỗi tải và thay bằng ô giữ chỗ nếu URL không dùng được.
        img.dataset.fallbackIcon = '💡';
        img.dataset.fallbackClass = 'media-fallback';
        img.src = url;
        preview.appendChild(img);
    }

    thumbnailInput?.addEventListener('input', () => {
        setUploadStatus('');
        refreshPreview();
    });

    /**
     * Tải ảnh lên NGAY khi người dùng chọn tệp, rồi đổ đường dẫn trả về vào ô
     * "Image URL". Nhờ vậy tip vẫn được lưu bằng một request JSON duy nhất, và
     * ô URL vẫn dùng được cho ảnh host ở nơi khác.
     *
     * Endpoint /api/v1/tips/image tự kiểm tra quyền (Premium / VIP / Admin).
     */
    const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

    fileInput?.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;

        // Kiểm tra tại chỗ để người dùng biết ngay, thay vì chờ một vòng mạng.
        // Server vẫn kiểm tra lại y hệt - đây chỉ là phản hồi sớm.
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
            const response = await fetch('/api/v1/tips/image', {
                method: 'POST',
                credentials: 'same-origin',
                body: formData
            });
            const result = await response.json();

            if (response.ok && result.success) {
                thumbnailInput.value = result.url;
                refreshPreview();
                setUploadStatus('Image uploaded — it is saved with the tip.', 'ok');
            } else {
                setUploadStatus(result.message || 'Could not upload the image.', 'error');
            }
        } catch (error) {
            console.error('Error uploading tip image:', error);
            setUploadStatus('Connection error while uploading. Please try again.', 'error');
        } finally {
            fileInput.disabled = false;
        }
    });

    // ---------- Thu thập & gửi ----------

    function collectCategories() {
        return [...document.querySelectorAll('.tip-category-checkbox:checked')].map(cb => cb.value);
    }

    function buildPayload() {
        const payload = {
            title: titleInput.value.trim(),
            content: contentInput.value,
            thumbnail_url: thumbnailInput.value.trim() || undefined,
            status: document.getElementById('fieldTipStatus').value || undefined,
            categories: collectCategories()
        };

        // Ô Featured chỉ hiện với admin; server cũng bỏ qua nếu người gửi không
        // phải admin, nên đây thuần tuý là tiện ích giao diện.
        const featuredBox = document.getElementById('fieldTipFeatured');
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
            markInvalid(titleInput, 'Give your tip a title');
            problems.push('Title is required');
            firstInvalid = titleInput;
        }
        if (!contentInput.value.trim()) {
            markInvalid(contentInput, 'Write the tip itself');
            problems.push('Tip content is required');
            firstInvalid = firstInvalid || contentInput;
        }

        if (problems.length) {
            showProblems(problems);
            // Đưa con trỏ về đúng ô lỗi đầu tiên để người dùng sửa được ngay.
            firstInvalid.focus({ preventScroll: true });
            return;
        }

        const url = mode === 'edit' ? `/api/v1/tips/${tipId}` : '/api/v1/tips';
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
                window.location.href = `/tips/detail/${result.data.id}`;
                return;
            }
            showAlert(result.message || 'Could not save the tip.');
        } catch (error) {
            console.error('Error saving tip:', error);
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
            title: 'Delete this tip?',
            lead: 'This tip will be moved to Trash and removed from public view.',
            detail: 'It is not permanently deleted immediately - an administrator can still restore it afterwards.',
            confirmLabel: 'Delete tip',
            danger: true
        });
        if (!confirmed) { deleteBtn.disabled = false; return; }

        try {
            const response = await fetch(`/api/v1/tips/${tipId}`, {
                method: 'DELETE',
                credentials: 'same-origin'
            });

            if (response.status === 204) {
                window.location.href = '/profile/tips';
                return;
            }
            const result = await response.json().catch(() => ({}));
            showAlert(result.message || 'Could not delete the tip.');
        } catch (error) {
            console.error('Error deleting tip:', error);
            showAlert('Connection error. Please try again.');
        }
        deleteBtn.disabled = false;
    });
});
