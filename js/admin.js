document.addEventListener('DOMContentLoaded', async () => {
    const status = document.getElementById('admin-status');
    const token = sessionStorage.getItem('loadpool_api_token');
    if (!token || !window.LOADPOOL_API_BASE) {
        status.textContent = 'Vui lòng đăng nhập tài khoản quản trị để xem dữ liệu.';
        return;
    }
    async function get(path) {
        const response = await fetch(window.LOADPOOL_API_BASE + path, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
        if (response.status === 401) {
            sessionStorage.removeItem('loadpool_api_token');
            sessionStorage.removeItem('loadpool_demo_role');
            location.href = 'login.html?session=expired';
            throw new Error('Phiên đăng nhập đã hết hạn.');
        }
        if (!response.ok) throw new Error(response.status === 403 ? 'Tài khoản không có quyền quản trị.' : 'Không thể tải dữ liệu.');
        return response.json();
    }
    function show(id, values, format, empty) {
        const container = document.getElementById(id);
        container.replaceChildren();
        if (!values.length) { container.textContent = empty; return; }
        const list = document.createElement('ul');
        list.className = 'list-group list-group-flush';
        for (const value of values) {
            const item = document.createElement('li');
            item.className = 'list-group-item';
            item.textContent = format(value);
            list.append(item);
        }
        container.append(list);
        if (values.length === 100) container.append(document.createTextNode(' Chỉ hiển thị 100 mục đầu tiên.'));
    }
    try {
        const [users, pending] = await Promise.all([get('/api/admin/users'), get('/api/admin/driver-verifications')]);
        const roles = { farmer: 'Nông dân', merchant: 'Thương lái', driver: 'Tài xế', admin: 'Quản trị viên' };
        show('user-list', users.users, user => user.name + ' · ' + (roles[user.role] || 'Không xác định'), 'Chưa có tài khoản.');
        show('verification-list', pending.requests, entry => entry.name + ' · Chờ xác minh · ' + new Date(entry.createdAt).toLocaleDateString('vi-VN'), 'Chưa có yêu cầu chờ xác minh.');
    } catch (error) { status.textContent = error instanceof TypeError ? 'Không thể kết nối máy chủ.' : error.message; }
});
