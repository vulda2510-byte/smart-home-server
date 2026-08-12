// public/js/announcement-settings.js
// Ô "Announcement Settings" trong Profile > Settings.
//
// Tách khỏi profile.js để trang Settings không phải biết gì về module
// Announcement ngoài hai ô đánh dấu; toàn bộ đường đi dữ liệu là
// /api/v1/announcements/settings -> controller -> service -> repository.

(function () {
    'use strict';

    const form = document.getElementById('announcementSettingsForm');
    if (!form) return;

    const website = document.getElementById('allowWebsiteAnnouncements');
    const email = document.getElementById('allowEmailAnnouncements');

    async function load() {
        try {
            const res = await fetch('/api/v1/announcements/settings');
            const data = await res.json();
            if (!res.ok || !data.success) return;
            website.checked = !!data.data.allowWebsite;
            email.checked = !!data.data.allowEmail;
        } catch (_) {
            // Không nạp được thì giữ nguyên trạng thái mặc định (bật cả hai);
            // lần Save tiếp theo vẫn ghi đúng những gì người dùng chọn.
        }
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        try {
            const res = await fetch('/api/v1/announcements/settings', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    allowWebsite: website.checked,
                    allowEmail: email.checked
                })
            });
            const data = await res.json();

            if (!res.ok || !data.success) {
                AppNotify.show({ type: 'error', title: 'Not saved', message: data.message || 'Could not save your preferences.' });
                return;
            }
            AppNotify.show({ type: 'success', title: 'Saved', message: data.message });
        } catch (_) {
            AppNotify.show({ type: 'error', title: 'Not saved', message: 'Could not reach the server.' });
        }
    });

    load();
})();
