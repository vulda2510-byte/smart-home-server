// public/js/admin-contest-winners.js
// Bảng chấm giải trên /admin/contests/:id.
//
// Gọi PUT/DELETE /api/v1/contests/:id/winners/:rank - hai endpoint tự chặn nếu
// người gọi không phải admin, nên ở client không có bất kỳ kiểm tra quyền nào.
// Mọi quy tắc (cuộc thi đã đóng chưa, bài đã duyệt chưa, hạng có trùng không)
// đều do service quyết định; ở đây chỉ gửi yêu cầu và hiển thị thông báo lỗi.

document.addEventListener('DOMContentLoaded', () => {
    const panel = document.getElementById('adminJudgePanel');
    if (!panel) return;

    const contestId = panel.dataset.contestId;
    if (!contestId) return;

    async function send(url, method, body, control) {
        control.disabled = true;
        try {
            const response = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: body ? JSON.stringify(body) : undefined
            });
            const result = await response.json().catch(() => ({}));

            if (response.ok && result.success) {
                // Nạp lại trang: bảng chấm giải, thẻ số liệu và khối Winners đều
                // được server dựng, nên vẽ lại toàn bộ là cách chắc chắn nhất để
                // ba nơi không hiển thị lệch nhau.
                window.location.reload();
                return;
            }
            alert(result.message || 'Could not update the winner.');
        } catch (error) {
            console.error('Error updating winner:', error);
            alert('Connection error. Please try again.');
        }
        control.disabled = false;
    }

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));

    /**
     * Contest Winner Announcement (Sprint 5 completion pass).
     *
     * Xem trước và phát hành gọi thẳng announcement.service qua
     * contestService - hai route mới đứng cạnh setWinner/removeWinner. Không
     * reload cả trang ở đây: reload sẽ đóng luôn khung xem trước vừa mở.
     */
    async function fetchJson(url, options) {
        const response = await fetch(url, {
            credentials: 'same-origin',
            headers: options && options.body ? { 'Content-Type': 'application/json' } : undefined,
            ...options
        });
        return { ok: response.ok, body: await response.json().catch(() => ({})) };
    }

    function renderPreview(panel, preview) {
        const body = panel.querySelector('.admin-judge-announcement-body');
        const publishBtn = panel.querySelector('.judge-publish-announcement');

        if (!preview) {
            body.innerHTML = '<p class="text-muted">No winner announcement is pending for this rank yet.</p>';
            publishBtn.disabled = true;
            return;
        }

        const statusLabel = {
            published: 'Already published',
            approved: 'Pending — not sent yet',
            partially_published: 'Partially sent'
        }[preview.batchStatus] || preview.status;

        body.innerHTML = `
            <p><strong>${esc(preview.title)}</strong></p>
            <p>${esc(preview.content)}</p>
            <p class="text-muted text-sm">
                Status: ${esc(statusLabel)} &nbsp;•&nbsp; Recipients: ${Number(preview.recipientCount) || 0}
            </p>
        `;
        publishBtn.disabled = preview.batchStatus === 'published';
    }

    panel.addEventListener('click', async (e) => {
        const row = e.target.closest('.admin-judge-row');
        const announcementPanel = e.target.closest('.admin-judge-announcement-panel');

        if (row) {
            const rank = row.dataset.rank;
            const base = `/api/v1/contests/${encodeURIComponent(contestId)}/winners/${encodeURIComponent(rank)}`;

            if (e.target.classList.contains('judge-save')) {
                const submissionId = row.querySelector('.judge-submission')?.value || '';
                const prize = row.querySelector('.judge-prize')?.value.trim() || '';

                // Chọn "— no winner —" rồi bấm Save nghĩa là gỡ giải của hạng này.
                if (!submissionId) {
                    if (!confirm('No entry selected. Remove the winner for this rank?')) return;
                    send(base, 'DELETE', null, e.target);
                    return;
                }

                send(base, 'PUT', { submission_id: submissionId, prize: prize || undefined }, e.target);
                return;
            }

            if (e.target.classList.contains('judge-remove')) {
                if (!confirm('Remove the winner for this rank?')) return;
                send(base, 'DELETE', null, e.target);
                return;
            }

            if (e.target.classList.contains('judge-preview-announcement')) {
                const rankPanel = panel.querySelector(`.admin-judge-announcement-panel[data-rank="${rank}"]`);
                if (!rankPanel) return;

                e.target.disabled = true;
                const { ok, body } = await fetchJson(`${base}/announcement`);
                e.target.disabled = false;

                if (!ok) {
                    alert(body.message || 'Could not load the announcement preview.');
                    return;
                }
                renderPreview(rankPanel, body.data);
                rankPanel.hidden = false;
                return;
            }
        }

        if (announcementPanel && e.target.classList.contains('judge-publish-announcement')) {
            const rank = announcementPanel.dataset.rank;
            const sendEmail = announcementPanel.querySelector('.judge-send-email')?.checked;
            // Email CHỈ gửi khi admin tự bật ô này - bỏ trống nghĩa là chỉ Website.
            const channel = sendEmail ? 'website_email' : 'website';

            e.target.disabled = true;
            const { ok, body } = await fetchJson(
                `/api/v1/contests/${encodeURIComponent(contestId)}/winners/${encodeURIComponent(rank)}/announcement/publish`,
                { method: 'PATCH', body: JSON.stringify({ channel }) }
            );
            e.target.disabled = false;

            if (!ok) {
                alert(body.message || 'Could not publish the announcement.');
                return;
            }
            renderPreview(announcementPanel, body.data);
        }
    });
});
