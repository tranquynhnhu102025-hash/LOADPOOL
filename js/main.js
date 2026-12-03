// Preview only: this client-side policy does not authenticate users or protect data.
const demoRole = sessionStorage.getItem('loadpool_demo_role');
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
if (!roleNames[demoRole]) {
    location.replace('login.html');
} else if (pageRoles[currentPage] && !pageRoles[currentPage].includes(demoRole)) {
    location.replace('index.html');
}

document.addEventListener('DOMContentLoaded', () => {
    if (!roleNames[demoRole] || (pageRoles[currentPage] && !pageRoles[currentPage].includes(demoRole))) return;
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) return;
    sidebar.querySelectorAll('a[href]').forEach(link => {
        const destination = link.getAttribute('href');
        if (pageRoles[destination] && !pageRoles[destination].includes(demoRole)) link.remove();
        if (destination === 'login.html') {
            const label = link.querySelector('.i18n');
            if (label) {
                label.textContent = 'Đổi vai trò thử';
                label.dataset.vi = 'Đổi vai trò thử';
                label.dataset.en = 'Change preview role';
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

    const main = document.querySelector('.main-content');
    const notice = document.createElement('div');
    notice.className = 'role-preview-notice';
    notice.textContent = sessionStorage.getItem('loadpool_api_token')
        ? 'Vai trò giao diện: ' + roleNames[demoRole] + '. Nguồn hàng kết nối API; các phần còn lại vẫn là dữ liệu mô phỏng.'
        : 'Đang xem thử: ' + roleNames[demoRole] + '. Đây là dữ liệu mẫu, chưa có đăng nhập và phân quyền bảo mật.';
    main.prepend(notice);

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
