// public/js/recipe-form.js
// Form Tạo / Sửa công thức: quản lý các dòng động (nguyên liệu, bước, ảnh) và
// gửi toàn bộ dữ liệu lồng nhau trong MỘT request tới API - server ghi trong
// một transaction nên không bao giờ có công thức lưu dở dang.

document.addEventListener('DOMContentLoaded', () => {
    const page = document.querySelector('.recipe-form-page');
    if (!page) return;

    const form = document.getElementById('recipeForm');
    const alertBox = document.getElementById('recipeFormAlert');
    const submitBtn = document.getElementById('submitRecipeBtn');
    const deleteBtn = document.getElementById('deleteRecipeBtn');

    const mode = page.dataset.mode;
    const recipeId = page.dataset.recipeId;

    const ingredientRows = document.getElementById('ingredientRows');
    const stepRows = document.getElementById('stepRows');
    const imageRows = document.getElementById('imageRows');

    function showAlert(message, isError = true) {
        if (!alertBox) return;
        alertBox.hidden = false;
        alertBox.className = `card p-20 mt-30 text-center ${isError ? 'text-danger' : 'text-muted'}`;
        alertBox.textContent = message;
        alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    // Kiểm tra tại chỗ trước khi gửi, để người dùng thấy đúng ô nào thiếu thay
    // vì chỉ nhận một dòng lỗi chung từ server.
    function clearFieldErrors() {
        form.querySelectorAll('.field-error').forEach(el => el.remove());
        form.querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
    }

    function markInvalid(input, message) {
        input.classList.add('is-invalid');
        const note = document.createElement('span');
        note.className = 'field-error';
        note.textContent = message;
        input.insertAdjacentElement('afterend', note);
    }

    // Dòng đã điền dở (có ô này thiếu ô kia) là lỗi; dòng trống hoàn toàn thì bỏ qua.
    function validateNestedRows() {
        const problems = [];

        ingredientRows.querySelectorAll('.ingredient-row').forEach((row, i) => {
            const name = row.querySelector('.ing-name');
            const qty = row.querySelector('.ing-qty');
            const unit = row.querySelector('.ing-unit');
            const touched = [name, qty, unit, row.querySelector('.ing-note')].some(f => f.value.trim());
            if (!touched) return;

            if (!name.value.trim()) { markInvalid(name, 'Name is required'); problems.push(`Ingredient ${i + 1}: name is required`); }
            if (qty.value.trim() === '') { markInvalid(qty, 'Quantity is required'); problems.push(`Ingredient ${i + 1}: quantity is required`); }
            else if (Number(qty.value) < 0) { markInvalid(qty, 'Must be 0 or more'); problems.push(`Ingredient ${i + 1}: quantity cannot be negative`); }
            if (!unit.value.trim()) { markInvalid(unit, 'Unit is required'); problems.push(`Ingredient ${i + 1}: unit is required`); }
        });

        stepRows.querySelectorAll('.step-row').forEach((row, i) => {
            const instruction = row.querySelector('.step-instruction');
            const touched = [instruction, row.querySelector('.step-title'), row.querySelector('.step-image')].some(f => f.value.trim());
            if (!touched) return;
            if (!instruction.value.trim()) { markInvalid(instruction, 'Instruction is required'); problems.push(`Step ${i + 1}: instruction is required`); }
        });

        imageRows.querySelectorAll('.image-row').forEach((row, i) => {
            const url = row.querySelector('.img-url');
            const touched = [url, row.querySelector('.img-alt')].some(f => f.value.trim());
            if (!touched) return;
            if (!url.value.trim()) { markInvalid(url, 'Image URL is required'); problems.push(`Image ${i + 1}: URL is required`); }
        });

        return problems;
    }

    function showProblems(problems) {
        if (!alertBox) return;
        alertBox.hidden = false;
        alertBox.className = 'card p-20 mt-30 text-danger';
        alertBox.innerHTML = `<strong>Please fix the following:</strong>
            <ul class="form-error-list mt-10">${problems.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`;
        alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    // ---------- Dòng động ----------

    function ingredientRowHtml(data = {}) {
        return `
            <div class="nested-row ingredient-row flex-between gap-buttons mt-10" style="align-items: flex-end;">
                <div style="flex: 2;">
                    <label class="form-label text-sm">Name *</label>
                    <input type="text" class="form-input ing-name" maxlength="100" value="${escapeHtml(data.name)}">
                </div>
                <div style="flex: 1;">
                    <label class="form-label text-sm">Quantity *</label>
                    <input type="number" step="0.01" min="0" class="form-input ing-qty" value="${escapeHtml(data.quantity)}">
                </div>
                <div style="flex: 1;">
                    <label class="form-label text-sm">Unit *</label>
                    <input type="text" class="form-input ing-unit" maxlength="50" value="${escapeHtml(data.unit)}">
                </div>
                <div style="flex: 2;">
                    <label class="form-label text-sm">Note</label>
                    <input type="text" class="form-input ing-note" maxlength="255" value="${escapeHtml(data.note)}">
                </div>
                <button type="button" class="btn btn-outline btn-sm remove-row">Remove</button>
            </div>
        `;
    }

    function stepRowHtml(data = {}) {
        return `
            <div class="nested-row step-row card p-20 mt-10">
                <div class="flex-between">
                    <span class="badge step-index">Step</span>
                    <button type="button" class="btn btn-outline btn-sm remove-row">Remove</button>
                </div>
                <div class="mt-10">
                    <label class="form-label text-sm">Title</label>
                    <input type="text" class="form-input step-title" maxlength="255" value="${escapeHtml(data.title)}">
                </div>
                <div class="mt-10">
                    <label class="form-label text-sm">Instruction *</label>
                    <textarea class="form-input step-instruction" rows="3">${escapeHtml(data.instruction)}</textarea>
                </div>
                <div class="mt-10">
                    <label class="form-label text-sm">Image URL</label>
                    <input type="text" class="form-input step-image" maxlength="255" value="${escapeHtml(data.image_url)}">
                </div>
            </div>
        `;
    }

    function imageRowHtml(data = {}) {
        return `
            <div class="nested-row image-row flex-between gap-buttons mt-10" style="align-items: flex-end;">
                <div style="flex: 3;">
                    <label class="form-label text-sm">Image URL *</label>
                    <input type="text" class="form-input img-url" maxlength="255" value="${escapeHtml(data.image_url)}">
                </div>
                <div style="flex: 2;">
                    <label class="form-label text-sm">Alt text</label>
                    <input type="text" class="form-input img-alt" maxlength="255" value="${escapeHtml(data.alt_text)}">
                </div>
                <button type="button" class="btn btn-outline btn-sm remove-row">Remove</button>
            </div>
        `;
    }

    function addRow(container, html) {
        container.insertAdjacentHTML('beforeend', html);
        renumberSteps();
    }

    // Số thứ tự bước chỉ để hiển thị; server luôn đánh lại số theo thứ tự gửi lên.
    function renumberSteps() {
        stepRows.querySelectorAll('.step-row .step-index').forEach((el, i) => {
            el.textContent = `Step ${i + 1}`;
        });
    }

    // Xoá dòng (uỷ quyền sự kiện nên áp dụng cho cả dòng thêm sau).
    document.addEventListener('click', (e) => {
        if (!e.target.classList.contains('remove-row')) return;
        e.target.closest('.nested-row')?.remove();
        renumberSteps();
    });

    document.getElementById('addIngredientBtn')?.addEventListener('click', () => addRow(ingredientRows, ingredientRowHtml()));
    document.getElementById('addStepBtn')?.addEventListener('click', () => addRow(stepRows, stepRowHtml()));
    document.getElementById('addImageBtn')?.addEventListener('click', () => addRow(imageRows, imageRowHtml()));

    // ---------- Đổ dữ liệu có sẵn khi Sửa ----------

    function readSeed(name) {
        try { return JSON.parse(page.dataset[name] || '[]'); } catch { return []; }
    }

    readSeed('ingredients').forEach(i => addRow(ingredientRows, ingredientRowHtml(i)));
    readSeed('steps').forEach(s => addRow(stepRows, stepRowHtml(s)));
    readSeed('images').forEach(im => addRow(imageRows, imageRowHtml(im)));

    // Form trống (Tạo mới) vẫn nên có sẵn một dòng để người dùng bắt đầu ngay.
    if (ingredientRows.children.length === 0) addRow(ingredientRows, ingredientRowHtml());
    if (stepRows.children.length === 0) addRow(stepRows, stepRowHtml());

    // ---------- Thu thập & gửi ----------

    // Bỏ qua dòng hoàn toàn trống để người dùng không bị báo lỗi vì một dòng
    // họ chưa từng điền. Dòng điền dở vẫn được gửi lên để server báo lỗi rõ ràng.
    function collectIngredients() {
        return [...ingredientRows.querySelectorAll('.ingredient-row')].map(row => ({
            name: row.querySelector('.ing-name').value.trim(),
            quantity: row.querySelector('.ing-qty').value.trim(),
            unit: row.querySelector('.ing-unit').value.trim(),
            note: row.querySelector('.ing-note').value.trim()
        })).filter(i => i.name || i.quantity || i.unit || i.note);
    }

    function collectSteps() {
        return [...stepRows.querySelectorAll('.step-row')].map(row => ({
            title: row.querySelector('.step-title').value.trim(),
            instruction: row.querySelector('.step-instruction').value.trim(),
            image_url: row.querySelector('.step-image').value.trim()
        })).filter(s => s.title || s.instruction || s.image_url);
    }

    function collectImages() {
        return [...imageRows.querySelectorAll('.image-row')].map(row => ({
            image_url: row.querySelector('.img-url').value.trim(),
            alt_text: row.querySelector('.img-alt').value.trim()
        })).filter(im => im.image_url || im.alt_text);
    }

    function collectCategories() {
        return [...document.querySelectorAll('.category-checkbox:checked')].map(cb => cb.value);
    }

    // Bỏ các trường số để trống khỏi payload: gửi chuỗi rỗng sẽ trượt isInt.
    function numberOrUndefined(id) {
        const value = document.getElementById(id).value.trim();
        return value === '' ? undefined : Number(value);
    }

    function buildPayload() {
        const payload = {
            title: document.getElementById('fieldTitle').value.trim(),
            description: document.getElementById('fieldDescription').value.trim(),
            thumbnail_url: document.getElementById('fieldThumbnail').value.trim() || undefined,
            prep_time_minutes: numberOrUndefined('fieldPrep'),
            cook_time_minutes: numberOrUndefined('fieldCook'),
            servings: numberOrUndefined('fieldServings'),
            difficulty: document.getElementById('fieldDifficulty').value || undefined,
            status: document.getElementById('fieldStatus').value || undefined,
            ingredients: collectIngredients(),
            steps: collectSteps(),
            images: collectImages(),
            categories: collectCategories(),
            tags: document.getElementById('fieldTags').value.trim()
        };

        // Ô cấp truy cập / featured chỉ hiện với admin; server cũng bỏ qua nếu
        // người gửi không phải admin, nên đây thuần tuý là tiện ích giao diện.
        const planSelect = document.getElementById('fieldRequiredPlan');
        if (planSelect) payload.required_plan_id = planSelect.value === '' ? null : planSelect.value;
        const featuredBox = document.getElementById('fieldIsFeatured');
        if (featuredBox) payload.is_featured = featuredBox.checked;

        Object.keys(payload).forEach(k => payload[k] === undefined && delete payload[k]);
        return payload;
    }

    form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (alertBox) alertBox.hidden = true;
        clearFieldErrors();

        const problems = [];
        const titleInput = document.getElementById('fieldTitle');
        if (!titleInput.value.trim()) {
            markInvalid(titleInput, 'Title is required');
            problems.push('Title is required');
        }
        problems.push(...validateNestedRows());

        if (problems.length) {
            showProblems(problems);
            return;
        }

        const payload = buildPayload();

        const url = mode === 'edit' ? `/api/v1/recipes/${recipeId}` : '/api/v1/recipes';
        const method = mode === 'edit' ? 'PUT' : 'POST';

        const originalText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Saving...';

        try {
            const response = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify(payload)
            });
            const result = await response.json();

            if (response.ok && result.success) {
                window.location.href = `/recipes/detail/${result.data.id}`;
                return;
            }
            showAlert(result.message || 'Could not save the recipe.');
        } catch (error) {
            console.error('Error saving recipe:', error);
            showAlert('Connection error. Please try again.');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    });

    // ---------- Xoá ----------
    // Sprint G Phần 1: hộp thoại xác nhận dùng chung, lời văn khớp với việc
    // backend xoá MỀM (chuyển vào Trash) thay vì xoá vĩnh viễn ngay lập tức.
    deleteBtn?.addEventListener('click', async () => {
        // confirmAction() không chặn luồng như confirm() của trình duyệt, nên
        // nút phải tự khoá NGAY khi bấm để một cú double-click không mở hai
        // hộp thoại xác nhận chồng nhau.
        if (deleteBtn.disabled) return;
        deleteBtn.disabled = true;
        const confirmed = await window.LifecycleUI.confirmAction({
            title: 'Delete this recipe?',
            lead: 'This recipe will be moved to Trash and removed from public view.',
            detail: 'It is not permanently deleted immediately - an administrator can still restore it afterwards.',
            confirmLabel: 'Delete recipe',
            danger: true
        });
        if (!confirmed) { deleteBtn.disabled = false; return; }

        try {
            const response = await fetch(`/api/v1/recipes/${recipeId}`, {
                method: 'DELETE',
                credentials: 'same-origin'
            });

            if (response.status === 204) {
                window.location.href = '/profile/recipes';
                return;
            }
            const result = await response.json().catch(() => ({}));
            showAlert(result.message || 'Could not delete the recipe.');
            deleteBtn.disabled = false;
        } catch (error) {
            console.error('Error deleting recipe:', error);
            showAlert('Connection error. Please try again.');
            deleteBtn.disabled = false;
        }
    });
});
