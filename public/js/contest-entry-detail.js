// public/js/contest-entry-detail.js
// Trang chi tiết bài dự thi được render sẵn ở server, nên script này chỉ lo
// đúng một việc: nút Rút bài cho chủ sở hữu / admin. Quyền do API kiểm tra lại.

document.addEventListener('DOMContentLoaded', () => {
    const deleteBtn = document.getElementById('deleteEntryDetailBtn');
    if (!deleteBtn) return;

    deleteBtn.addEventListener('click', async () => {
        const entryId = deleteBtn.dataset.entryId;
        if (!entryId || deleteBtn.disabled) return;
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
            alert(result.message || 'Could not withdraw the entry.');
        } catch (error) {
            console.error('Error deleting entry:', error);
            alert('Connection error. Please try again.');
        }
        deleteBtn.disabled = false;
    });
});
