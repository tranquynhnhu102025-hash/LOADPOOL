document.addEventListener('DOMContentLoaded', async () => {
    const message = document.getElementById('harvest-message');
    const list = document.getElementById('harvest-list');
    const form = document.getElementById('harvest-form');
    const token = sessionStorage.getItem('loadpool_api_token');
    const base = window.LOADPOOL_API_BASE;
    if (!base) { message.textContent = 'Chưa cấu hình địa chỉ máy chủ API.'; return; }
    if (!token) {
        message.textContent = 'Đăng nhập tài khoản thử nghiệm API để xem và đăng nguồn hàng. ';
        const link = document.createElement('a'); link.href = 'login.html'; link.textContent = 'Đến trang đăng nhập'; message.append(link);
        return;
    }
    async function request(path, options = {}) {
        const response = await fetch(base + path, { ...options, headers: { Authorization: 'Bearer ' + token, ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
        const data = await response.json();
        if (!response.ok) throw new Error(response.status === 401 ? 'Phiên đã hết hạn. Vui lòng đăng nhập lại.' : (data.error || 'Không thể xử lý yêu cầu.'));
        return data;
    }
    function textElement(tag, className, text) {
        const element = document.createElement(tag); element.className = className; element.textContent = text; return element;
    }
    try {
        const { user } = await request('/api/auth/me');
        if (!['farmer', 'merchant', 'admin'].includes(user.role)) { message.textContent = 'Vai trò này không có quyền xem nguồn hàng.'; return; }
        form.hidden = user.role !== 'farmer';
        async function refresh() {
            const { items } = await request('/api/harvests');
            list.replaceChildren();
            message.textContent = items.length ? '' : (user.role === 'farmer' ? 'Bạn chưa đăng nguồn hàng nào.' : 'Chưa có nguồn hàng sẵn sàng.');
            for (const item of items) {
                const col = document.createElement('div'); col.className = 'col-md-6 col-xl-4';
                const card = document.createElement('article'); card.className = 'border rounded-3 p-3 h-100 bg-light';
                card.append(textElement('h6', 'fw-bold text-success', item.crop));
                card.append(textElement('p', 'mb-1', 'Khối lượng: ' + item.quantityKg.toLocaleString('vi-VN') + ' kg'));
                card.append(textElement('p', 'mb-1', 'Khu vực: ' + item.location));
                card.append(textElement('p', 'mb-2', 'Dự kiến thu hoạch: ' + item.harvestDate.split('-').reverse().join('/')));
                card.append(textElement('p', 'small fw-bold', item.reservedByMe ? 'Bạn đã giữ chỗ · Chờ xác nhận giao dịch' : item.status === 'reserved' ? 'Đã được giữ chỗ' : 'Đang chờ thương lái'));
                if (user.role === 'merchant' && item.status === 'available') {
                    const button = textElement('button', 'btn btn-success fw-bold', 'Giữ chỗ nguồn hàng'); button.type = 'button';
                    button.addEventListener('click', async () => {
                        button.disabled = true;
                        try { const result = await request('/api/harvests/' + encodeURIComponent(item.id) + '/reserve', { method: 'POST' }); await refresh(); message.textContent = result.message; }
                        catch (error) { message.textContent = error instanceof TypeError ? 'Mất kết nối. Hãy tải lại để kiểm tra trạng thái trước khi thử lại.' : error.message; button.disabled = false; }
                    });
                    card.append(button);
                }
                col.append(card); list.append(col);
            }
        }
        form.addEventListener('submit', async event => {
            event.preventDefault();
            const submit = form.querySelector('button[type=submit]'); submit.disabled = true;
            try {
                await request('/api/harvests', { method: 'POST', body: JSON.stringify({
                    crop: document.getElementById('harvest-crop').value,
                    quantityKg: Number(document.getElementById('harvest-quantity').value),
                    location: document.getElementById('harvest-location').value,
                    harvestDate: document.getElementById('harvest-date').value
                }) });
                form.reset(); await refresh(); message.textContent = 'Đã đăng nguồn hàng.';
            } catch (error) { message.textContent = error instanceof TypeError ? 'Mất kết nối. Hãy tải lại danh sách trước khi đăng lại.' : error.message; }
            finally { submit.disabled = false; }
        });
        await refresh();
    } catch (error) { message.textContent = error instanceof TypeError ? 'Không thể kết nối máy chủ. Vui lòng thử lại.' : error.message; }
});
