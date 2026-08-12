// public/js/admin-membership-member-detail.js
// Admin > Member Detail (Sprint 10 Part 1 - Membership Admin Center).
// CHỈ ĐỌC - trang này không gửi bất kỳ request ghi nào.

(function () {
    'use strict';

    const container = document.getElementById('memberDetailBody');
    if (!container) return;

    const esc = window.escapeHtml || (v => String(v == null ? '' : v));
    const shortDate = window.formatShortDate || (v => (v ? new Date(v).toLocaleDateString() : '—'));

    let subscriptionId = '';
    try {
        subscriptionId = JSON.parse(document.getElementById('memberDetailSubscriptionId').textContent);
    } catch (_) { subscriptionId = ''; }

    function money(v) {
        return v === null || v === undefined ? '—' : `$${Number(v).toFixed(2)}`;
    }

    function historyRows(list, emptyLabel) {
        if (!list.length) return `<p class="text-muted">${esc(emptyLabel)}</p>`;
        return `<table class="admin-table">
            <thead><tr><th>Date</th><th>Plan</th><th>Status</th><th>Amount</th><th>Period</th></tr></thead>
            <tbody>${list.map(h => `<tr>
                <td>${esc(shortDate(h.createdAt))}</td>
                <td>${esc(h.planName || '—')}</td>
                <td>${esc(h.statusLabel)}</td>
                <td>${money(h.amountPaid)}</td>
                <td>${esc(shortDate(h.startDate))} — ${esc(shortDate(h.endDate))}</td>
            </tr>`).join('')}</tbody>
        </table>`;
    }

    function render(detail) {
        const { subscription, account, membership, billing, timeline, renewalHistory, paymentHistory } = detail;

        container.innerHTML = `
            <div class="content-card mb-24">
                <div class="flex-between mb-24">
                    <h3 class="card-title"><i class="fa-solid fa-user"></i> Account Information</h3>
                    <span class="sub-status sub-status-${esc(subscription.status)}">${esc(subscription.statusLabel)}</span>
                </div>
                ${account ? `
                    <div class="detail-grid">
                        <div><span class="detail-label">Name</span><span class="detail-value">${esc(account.name)}</span></div>
                        <div><span class="detail-label">Username</span><span class="detail-value">${esc(account.username)}</span></div>
                        <div><span class="detail-label">Email</span><span class="detail-value">${esc(account.email)}</span></div>
                        <div><span class="detail-label">Role</span><span class="detail-value">${esc(account.role)}</span></div>
                    </div>
                ` : '<p class="text-muted">Account no longer exists.</p>'}
            </div>

            <div class="content-card mb-24">
                <h3 class="card-title"><i class="fa-solid fa-id-card"></i> Membership Information</h3>
                <div class="detail-grid">
                    <div><span class="detail-label">Plan</span><span class="detail-value">${esc(membership.planName)}</span></div>
                    <div><span class="detail-label">Billing Cycle</span><span class="detail-value">${esc(membership.billingCycleLabel || '—')}</span></div>
                    <div><span class="detail-label">Billing Periods</span><span class="detail-value">${esc(membership.billingPeriods)}</span></div>
                    <div><span class="detail-label">Is Renewal</span><span class="detail-value">${membership.isRenewal ? 'Yes' : 'No'}</span></div>
                </div>
            </div>

            <div class="content-card mb-24">
                <h3 class="card-title"><i class="fa-solid fa-credit-card"></i> Billing Information</h3>
                <div class="detail-grid">
                    <div><span class="detail-label">Amount Paid</span><span class="detail-value">${money(billing.amountPaid)}</span></div>
                    <div><span class="detail-label">Currency</span><span class="detail-value">${esc((billing.currency || '').toUpperCase())}</span></div>
                    <div><span class="detail-label">Stripe Session</span><span class="detail-value">${esc(billing.stripeSessionId || '—')}</span></div>
                    <div><span class="detail-label">Stripe Payment Intent</span><span class="detail-value">${esc(billing.stripePaymentIntentId || '—')}</span></div>
                </div>
            </div>

            <div class="content-card mb-24">
                <h3 class="card-title"><i class="fa-solid fa-timeline"></i> Subscription Timeline</h3>
                <div class="detail-grid">
                    <div><span class="detail-label">Created</span><span class="detail-value">${esc(shortDate(timeline.createdAt))}</span></div>
                    <div><span class="detail-label">Start Date</span><span class="detail-value">${esc(shortDate(timeline.startDate))}</span></div>
                    <div><span class="detail-label">Expiration Date</span><span class="detail-value">${esc(shortDate(timeline.endDate))}</span></div>
                    <div><span class="detail-label">Cancelled At</span><span class="detail-value">${timeline.cancelledAt ? esc(shortDate(timeline.cancelledAt)) : '—'}</span></div>
                    <div><span class="detail-label">Last Updated</span><span class="detail-value">${esc(shortDate(timeline.updatedAt))}</span></div>
                </div>
            </div>

            <div class="content-card mb-24">
                <h3 class="card-title"><i class="fa-solid fa-rotate"></i> Renewal History</h3>
                ${historyRows(renewalHistory, 'No renewals yet.')}
            </div>

            <div class="content-card">
                <h3 class="card-title"><i class="fa-solid fa-receipt"></i> Payment History</h3>
                ${historyRows(paymentHistory, 'No payment history yet.')}
            </div>
        `;
    }

    async function load() {
        if (!subscriptionId) {
            container.innerHTML = '<p class="text-muted">No subscription selected.</p>';
            return;
        }
        try {
            const res = await fetch(`/api/v1/membership/admin/subscriptions/${subscriptionId}`);
            const data = await res.json();
            if (!res.ok || !data.success) {
                container.innerHTML = `<p class="text-muted">${esc(data.message || 'Could not load member detail.')}</p>`;
                return;
            }
            render(data.data);
        } catch (_) {
            container.innerHTML = '<p class="text-muted">Could not load member detail.</p>';
        }
    }

    load();
})();
