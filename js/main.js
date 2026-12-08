// Preview only: this client-side policy does not authenticate users or protect data.
let demoRole = sessionStorage.getItem('loadpool_demo_role');
const roleNames = { farmer: 'Nông dân', merchant: 'Thương lái', driver: 'Tài xế', admin: 'Quản trị viên' };
const pageRoles = {
    'index.html': ['farmer', 'merchant', 'driver', 'admin'],
    'create-order.html': ['farmer', 'admin'],
    'community-pool.html': ['farmer', 'merchant', 'admin'],
    'driver-portal.html': ['driver', 'admin'],
    'manage-trips.html': ['farmer', 'merchant', 'driver', 'admin'],
    'users.html': ['admin'],
    'qc.html': ['admin'],
    'ai-center.html': ['admin']
};
const currentPage = location.pathname.split('/').pop() || 'index.html';
if (!roleNames[demoRole] && !sessionStorage.getItem('loadpool_api_token')) {
    location.replace('login.html');
} else if (!sessionStorage.getItem('loadpool_api_token') && pageRoles[currentPage] && !pageRoles[currentPage].includes(demoRole)) {
    location.replace('index.html');
}

document.addEventListener('DOMContentLoaded', async () => {
    const token = sessionStorage.getItem('loadpool_api_token');
    if (token) {
        try {
            if (!window.LOADPOOL_API_BASE) throw new Error('Chưa cấu hình máy chủ.');
            const response = await fetch(window.LOADPOOL_API_BASE + '/api/auth/me', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
            if (response.status === 401) {
                sessionStorage.removeItem('loadpool_api_token');
                sessionStorage.removeItem('loadpool_demo_role');
                location.replace('login.html?session=expired');
                return;
            }
            if (!response.ok) throw new Error('Không thể kiểm tra phiên đăng nhập.');
            const { user } = await response.json();
            if (!roleNames[user.role]) throw new Error('Vai trò tài khoản không hợp lệ.');
            demoRole = user.role;
            sessionStorage.setItem('loadpool_demo_role', demoRole);
            if (pageRoles[currentPage] && !pageRoles[currentPage].includes(demoRole)) {
                location.replace('index.html');
                return;
            }
        } catch {
            const main = document.querySelector('.main-content');
            if (main) { main.replaceChildren(); main.textContent = 'Không thể kiểm tra đăng nhập. Vui lòng kiểm tra kết nối và tải lại trang.'; }
            return;
        }
    }
    if (!roleNames[demoRole] || (pageRoles[currentPage] && !pageRoles[currentPage].includes(demoRole))) return;
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) return;
    sidebar.querySelectorAll('a[href]').forEach(link => {
        const destination = link.getAttribute('href');
        if (pageRoles[destination] && !pageRoles[destination].includes(demoRole)) link.remove();
        if (destination === 'login.html') {
            const label = link.querySelector('.i18n');
            if (label) {
                label.textContent = token ? 'Tài khoản' : 'Đổi vai trò thử';
                label.dataset.vi = token ? 'Tài khoản' : 'Đổi vai trò thử';
                label.dataset.en = token ? 'Account' : 'Change preview role';
            }
        }
    });

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sidebar-toggle';
    button.textContent = '☰ Menu';
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-label', 'Mở hoặc đóng menu điều hướng');
    button.addEventListener('click', () => {
        const open = sidebar.classList.toggle('nav-open');
        button.setAttribute('aria-expanded', String(open));
    });
    sidebar.insertBefore(button, sidebar.querySelector('a'));
    sidebar.classList.add('nav-ready');
    if (sessionStorage.getItem('loadpool_api_token')) {
        const logout = document.createElement('button');
        logout.type = 'button'; logout.className = 'btn btn-outline-light mx-3 my-2'; logout.textContent = 'Đăng xuất';
        logout.addEventListener('click', async () => {
            logout.disabled = true;
            try {
                if (!window.LOADPOOL_API_BASE) throw new Error('Chưa cấu hình máy chủ.');
                const response = await fetch(window.LOADPOOL_API_BASE + '/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + sessionStorage.getItem('loadpool_api_token') } });
                if (!response.ok && response.status !== 401) throw new Error('Không thể đăng xuất. Vui lòng thử lại.');
                sessionStorage.removeItem('loadpool_api_token'); sessionStorage.removeItem('loadpool_demo_role');
                location.href = 'login.html';
            } catch (error) { logout.disabled = false; alert(error.message || 'Không thể kết nối máy chủ.'); }
        });
        sidebar.append(logout);
    }

    const main = document.querySelector('.main-content');
    const notice = document.createElement('div');
    notice.className = 'role-preview-notice';
    notice.textContent = sessionStorage.getItem('loadpool_api_token')
        ? 'Tài khoản: ' + roleNames[demoRole] + '. Chuyến xe và nguồn hàng sử dụng dữ liệu được lưu trên hệ thống.'
        : 'Đang xem thử: ' + roleNames[demoRole] + '. Đây là dữ liệu mẫu, chưa có đăng nhập và phân quyền bảo mật.';
    main.prepend(notice);
    if (['ai-center.html', 'qc.html'].includes(currentPage)) {
        const demoNotice = document.createElement('div');
        demoNotice.className = 'alert alert-warning';
        demoNotice.textContent = 'Trang này hiện chỉ là minh họa: số liệu và thao tác chưa phản ánh hoạt động thực tế.';
        notice.after(demoNotice);
    }

    if (currentPage === 'index.html' && demoRole !== 'admin') {
        const contents = {
            farmer: ['Chào bà con!', 'Tạo đơn để ghi lại hàng cần gửi và xem chuyến hàng.', 'Tạo đơn gửi hàng', 'create-order.html'],
            merchant: ['Chào thương lái!', 'Xem các chuyến hàng và trao đổi với người gửi.', 'Xem chuyến hàng', 'manage-trips.html'],
            driver: ['Chào tài xế!', 'Xem thông tin chuyến xe và khu vực dành cho tài xế.', 'Mở trang tài xế', 'driver-portal.html']
        };
        const [title, description, action, href] = contents[demoRole];
        const welcome = main.querySelector('.welcome-actions');
        welcome.querySelector('h2').textContent = title;
        welcome.querySelector('p').textContent = description;
        const buttons = welcome.querySelector('.welcome-buttons');
        buttons.replaceChildren();
        const primary = document.createElement('a');
        primary.href = href;
        primary.className = 'btn btn-success fw-bold';
        primary.textContent = action;
        buttons.append(primary);
        if (demoRole !== 'merchant') {
            const trips = document.createElement('a');
            trips.href = 'manage-trips.html';
            trips.className = 'btn btn-outline-success fw-bold';
            trips.textContent = 'Xem chuyến hàng';
            buttons.append(trips);
        }
        for (let element = welcome.nextElementSibling; element; element = element.nextElementSibling) element.hidden = true;
    }
    if (currentPage === 'manage-trips.html' && demoRole !== 'admin') {
        main.classList.add('trip-readonly');
        main.querySelectorAll('a[href="create-order.html"]').forEach(link => {
            if (demoRole !== 'farmer') link.remove();
        });
    }
});
