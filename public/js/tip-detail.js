// public/js/tip-detail.js
// Trang chi tiết Tip được render sẵn ở server, nên script này chỉ lo đúng một
// việc: nút Xoá cho chủ sở hữu / admin. Quyền vẫn do API kiểm tra lại.

document.addEventListener('DOMContentLoaded', () => {
    const deleteBtn = document.getElementById('deleteTipBtn');
    if (!deleteBtn) return;

    deleteBtn.addEventListener('click', async () => {
        const tipId = deleteBtn.dataset.tipId;
        // confirmAction() không chặn luồng như confirm() của trình duyệt, nên
        // khoá nút NGAY khi bấm để double-click không mở hai hộp thoại chồng nhau.
        if (!tipId || deleteBtn.disabled) return;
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
            alert(result.message || 'Could not delete the tip.');
        } catch (error) {
            console.error('Error deleting tip:', error);
            alert('Connection error. Please try again.');
        }
        deleteBtn.disabled = false;
    });
});
