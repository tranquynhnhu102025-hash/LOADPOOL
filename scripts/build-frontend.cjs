const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist');
const apiBase = (process.env.PUBLIC_API_BASE_URL || '').trim();
if (apiBase) {
  let parsed;
  try { parsed = new URL(apiBase); } catch { throw new Error('PUBLIC_API_BASE_URL phải là địa chỉ HTTPS hợp lệ.'); }
  if (parsed.protocol !== 'https:' || parsed.origin !== apiBase || parsed.username || parsed.password) {
    throw new Error('PUBLIC_API_BASE_URL phải là origin HTTPS, không có đường dẫn hoặc thông tin đăng nhập.');
  }
}
const pages = ['index.html', 'login.html', 'create-order.html', 'manage-trips.html', 'driver-portal.html', 'community-pool.html', 'users.html', 'qc.html', 'ai-center.html'];
const files = [...pages];
for (const [directory, extensions] of [['css', ['.css']], ['js', ['.js']], ['assets', ['.png', '.jpg', '.jpeg', '.webp', '.svg']]]) {
  for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !extensions.includes(path.extname(entry.name).toLowerCase())) continue;
    const relative = path.relative(root, path.join(entry.parentPath, entry.name));
    files.push(relative);
  }
}
const allowed = new Set(files);
if (fs.existsSync(output)) {
  for (const entry of fs.readdirSync(output, { withFileTypes: true, recursive: true })) {
    if (entry.isDirectory()) continue;
    const relative = path.relative(output, path.join(entry.parentPath, entry.name));
    if (!entry.isFile() || !allowed.has(relative)) throw new Error('dist chứa tệp ngoài danh sách frontend: ' + relative);
  }
}
fs.mkdirSync(output, { recursive: true });
for (const name of files) {
  fs.mkdirSync(path.dirname(path.join(output, name)), { recursive: true });
  fs.copyFileSync(path.join(root, name), path.join(output, name));
}
if (apiBase) {
  const target = path.join(output, 'js', 'api-config.js');
  fs.appendFileSync(target, '\nif (!["localhost", "127.0.0.1", ""].includes(location.hostname)) window.LOADPOOL_API_BASE = ' + JSON.stringify(apiBase) + ';\n');
}
console.log('Đã chuẩn bị các tệp frontend trong dist.');
