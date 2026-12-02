// Keep the navigation usable without JavaScript; enhance it on smaller screens.
document.addEventListener('DOMContentLoaded', () => {
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) return;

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
});
