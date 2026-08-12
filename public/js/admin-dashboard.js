// public/js/admin-dashboard.js
// Tách ra từ đoạn <script> nội tuyến trong admin/dashboard.ejs để view chỉ còn
// markup, giống các trang khác của dự án.

document.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('pendingFaqs');
    if (!container) return;

    // Dùng đúng markup .empty-state của Profile để mọi trang trông như một.
    function emptyState(icon, title, text = '') {
        return `<div class="empty-state">
            <i class="fa-regular ${icon} empty-state-icon"></i>
            <p class="empty-state-title">${escapeHtml(title)}</p>
            ${text ? `<p class="empty-state-text">${escapeHtml(text)}</p>` : ''}
        </div>`;
    }

    async function loadAdminFaqs() {
        try {
            const res = await fetch('/api/v1/faqs', { credentials: 'same-origin' });
            const result = await res.json();

            if (!result.success) {
                container.innerHTML = emptyState('fa-circle-xmark', 'Could not load FAQs');
                return;
            }

            const pending = result.data.filter(f => f.status === 'pending' || !f.answer);
            const answered = result.data.filter(f => f.status === 'answered' && f.answer);

            document.getElementById('statPending').textContent = pending.length;
            document.getElementById('statAnswered').textContent = answered.length;

            if (!pending.length) {
                container.innerHTML = emptyState('fa-circle-check', 'No pending questions', 'Every member question has been answered.');
                return;
            }

            container.innerHTML = pending.map(faq => `
                <div class="admin-faq-item" data-faq-id="${escapeHtml(faq.id)}">
                    <p class="admin-faq-question"><strong>Q:</strong> ${escapeHtml(faq.question)}</p>
                    <p class="admin-faq-meta">By @${escapeHtml(faq.author?.username || 'user')}</p>
                    <form class="answer-form">
                        <textarea rows="2" placeholder="Write an answer..." required></textarea>
                        <button type="submit" class="btn-gold-solid">Publish Answer</button>
                    </form>
                </div>
            `).join('');
        } catch (error) {
            console.error('Error loading FAQs:', error);
            container.innerHTML = emptyState('fa-plug-circle-xmark', 'Connection error');
        }
    }

    // Uỷ quyền sự kiện: form được vẽ lại sau mỗi lần tải nên không gắn trực tiếp.
    container.addEventListener('submit', async (e) => {
        if (!e.target.classList.contains('answer-form')) return;
        e.preventDefault();

        const card = e.target.closest('[data-faq-id]');
        const textarea = e.target.querySelector('textarea');
        const button = e.target.querySelector('button');
        const answer = textarea.value.trim();
        if (!answer) return;

        button.disabled = true;
        try {
            const res = await fetch(`/api/v1/faqs/${card.dataset.faqId}/answer`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ answer })
            });
            const result = await res.json();

            if (result.success) loadAdminFaqs();
            else { alert(result.message || 'Could not save the answer.'); button.disabled = false; }
        } catch (error) {
            console.error('Error saving answer:', error);
            alert('Connection error. Please try again.');
            button.disabled = false;
        }
    });

    loadAdminFaqs();
});
