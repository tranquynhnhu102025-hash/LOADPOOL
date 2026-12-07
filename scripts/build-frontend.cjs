const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist');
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
console.log('Đã chuẩn bị các tệp frontend trong dist.');
