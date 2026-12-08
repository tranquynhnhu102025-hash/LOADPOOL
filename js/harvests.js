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
        const response = await fetch(base + path, { ...options, headers: { Authorization: 'Bearer ' + token, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
        if (response.status === 401) {
            sessionStorage.removeItem('loadpool_api_token');
            sessionStorage.removeItem('loadpool_demo_role');
            location.href = 'login.html?session=expired';
            throw new Error('Phiên đã hết hạn. Vui lòng đăng nhập lại.');
        }
        const data = await response.json();
        if (!response.ok) {
            const error = new Error(data.error || 'Không thể xử lý yêu cầu.');
            error.status = response.status;
            throw error;
        }
        return data;
    }
    function textElement(tag, className, text) {
        const element = document.createElement(tag); element.className = className; element.textContent = text; return element;
    }
    try {
        const { user } = await request('/api/auth/me');
        if (!['farmer', 'merchant', 'admin'].includes(user.role)) { message.textContent = 'Vai trò này không có quyền xem nguồn hàng.'; return; }
        form.hidden = user.role !== 'farmer';
        const reload = textElement('button', 'btn btn-outline-success mb-3', 'Cập nhật danh sách');
        reload.type = 'button';
        list.before(reload);
        const more = textElement('button', 'btn btn-outline-success mt-3', 'Xem thêm nguồn hàng');
        more.type = 'button';
        more.hidden = true;
        list.after(more);
        let nextCursor = null;
        more.addEventListener('click', async () => {
            more.disabled = true;
            try { await refresh(true); }
            catch (error) { message.textContent = error instanceof TypeError ? 'Không thể tải thêm. Vui lòng kiểm tra kết nối.' : error.message; }
            finally { more.disabled = false; }
        });
        reload.addEventListener('click', async () => {
            reload.disabled = true;
            try { await refresh(); }
            catch (error) { message.textContent = error instanceof TypeError ? 'Không thể tải danh sách. Vui lòng kiểm tra kết nối.' : error.message; }
            finally { reload.disabled = false; }
        });
        let latestRefresh = 0;
        async function refresh(append = false) {
            if (append && !nextCursor) return;
            const refreshId = ++latestRefresh;
            message.textContent = 'Đang tải nguồn hàng…';
            const path = append ? '/api/harvests?cursor=' + encodeURIComponent(nextCursor) : '/api/harvests';
            const result = await request(path);
            if (refreshId !== latestRefresh) return;
            const { items } = result;
            if (!append) list.replaceChildren();
            nextCursor = result.nextCursor;
            more.hidden = !nextCursor;
            message.textContent = items.length || append ? '' : (user.role === 'farmer' ? 'Bạn chưa đăng nguồn hàng nào.' : 'Chưa có nguồn hàng sẵn sàng.');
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
                        try {
                            const result = await request('/api/harvests/' + encodeURIComponent(item.id) + '/reserve', { method: 'POST' });
                            try { await refresh(); message.textContent = result.message; }
                            catch { message.textContent = 'Đã giữ chỗ, nhưng chưa tải lại được danh sách. Hãy chọn Cập nhật danh sách.'; }
                        }
                        catch (error) {
                            if (error.status === 409) {
                                try { await refresh(); message.textContent = 'Nguồn hàng đã được giữ hoặc không còn sẵn. Danh sách đã được cập nhật.'; }
                                catch { message.textContent = 'Nguồn hàng không còn sẵn. Hãy cập nhật lại danh sách khi có kết nối.'; }
                            } else {
                                message.textContent = error instanceof TypeError ? 'Mất kết nối. Hãy tải lại để kiểm tra trạng thái trước khi thử lại.' : error.message;
                                button.disabled = false;
                            }
                        }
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
                const payload = JSON.stringify({
                    crop: document.getElementById('harvest-crop').value,
                    quantityKg: Number(document.getElementById('harvest-quantity').value),
                    location: document.getElementById('harvest-location').value,
                    harvestDate: document.getElementById('harvest-date').value
                });
                if (!window.crypto?.randomUUID) throw new Error('Trình duyệt không hỗ trợ gửi an toàn. Vui lòng dùng trình duyệt mới hoặc kết nối HTTPS.');
                const storageKey = 'loadpool_pending_harvest_' + user.id;
                let pending;
                try { pending = JSON.parse(sessionStorage.getItem(storageKey)); } catch { pending = null; }
                if (!pending || pending.payload !== payload || typeof pending.requestId !== 'string') {
                    pending = { payload, requestId: crypto.randomUUID() };
                    sessionStorage.setItem(storageKey, JSON.stringify(pending));
                }
                await request('/api/harvests', { method: 'POST', body: payload, headers: { 'Idempotency-Key': pending.requestId } });
                sessionStorage.removeItem(storageKey);
                form.reset();
                try { await refresh(); message.textContent = 'Đã đăng nguồn hàng.'; }
                catch { message.textContent = 'Đã đăng nguồn hàng, nhưng chưa tải lại được danh sách. Hãy chọn Cập nhật danh sách.'; }
            } catch (error) { message.textContent = error instanceof TypeError ? 'Mất kết nối. Bạn có thể thử đăng lại cùng thông tin; hệ thống sẽ kiểm tra yêu cầu trước đó.' : error.message; }
            finally { submit.disabled = false; }
        });
        await refresh();
    } catch (error) { message.textContent = error instanceof TypeError ? 'Không thể kết nối máy chủ. Vui lòng thử lại.' : error.message; }
});
