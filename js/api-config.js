// Điền origin API Render khi triển khai, ví dụ https://ten-dich-vu.onrender.com.
// Chỉ chứa địa chỉ công khai, không đặt mật khẩu hoặc khóa API ở đây.
window.LOADPOOL_API_BASE = ['localhost', '127.0.0.1', ''].includes(location.hostname)
    ? 'http://localhost:3000'
    : '';
