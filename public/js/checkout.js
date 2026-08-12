/* ==========================================================================
   CHECKOUT PAGE LOGIC & STRIPE REDIRECT HANDLER
   ==========================================================================
   Trang checkout.ejs đã render sẵn tên gói / tổng tiền từ server (dữ liệu
   thật trong membership_plans). File này chỉ còn việc gửi plan_id + periods
   lên server để tạo phiên thanh toán Stripe - không tự tính giá ở client nữa. */

document.addEventListener('DOMContentLoaded', () => {
    const btnProceed = document.getElementById('btnProceedPayment');
    const alertBox = document.getElementById('checkoutAlert');
    const inputPlanId = document.getElementById('inputPlanId');
    const inputPeriods = document.getElementById('inputPeriods');

    if (btnProceed) {
        btnProceed.addEventListener('click', async (e) => {
            e.preventDefault();
            btnProceed.disabled = true;
            btnProceed.innerText = 'CONNECTING TO SECURE GATEWAY...';

            try {
                const response = await fetch('/api/v1/stripe/create-checkout-session', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        plan_id: inputPlanId ? Number(inputPlanId.value) : undefined,
                        periods: inputPeriods ? Number(inputPeriods.value) : 1
                    })
                });

                const data = await response.json();

                if (response.ok && data.success && data.checkoutUrl) {
                    window.location.href = data.checkoutUrl;
                } else {
                    // Fallback: nếu API chưa sẵn sàng, submit form truyền thống
                    const form = document.getElementById('checkoutForm');
                    if (form) {
                        form.submit();
                    } else {
                        showAlert(data.message || 'Failed to initialize payment session. Please try again.');
                        resetButton();
                    }
                }
            } catch (error) {
                console.error('Checkout error:', error);
                // Nếu fetch API lỗi kết nối, submit form fallback
                const form = document.getElementById('checkoutForm');
                if (form) {
                    form.submit();
                } else {
                    showAlert('A network error occurred. Please check your connection.');
                    resetButton();
                }
            }
        });
    }

    function showAlert(msg) {
        if (alertBox) {
            alertBox.innerText = msg;
            alertBox.style.display = 'block';
        }
    }

    function resetButton() {
        if (btnProceed) {
            btnProceed.disabled = false;
            btnProceed.innerText = 'PROCEED TO SECURE PAYMENT';
        }
    }
});
