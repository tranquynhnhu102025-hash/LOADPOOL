import { readConfig } from './config.js';
import { connectDatabase } from './db.js';
import { hashPassword } from './security.js';

let client;
try {
  const config = readConfig();
  const { ADMIN_NAME: name, ADMIN_PHONE: phone, ADMIN_PASSWORD: password } = process.env;
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100 ||
      typeof phone !== 'string' || !/^0[0-9]{9}$/.test(phone) ||
      typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw new Error('Cần ADMIN_NAME, ADMIN_PHONE và ADMIN_PASSWORD hợp lệ trong biến môi trường.');
  }
  const connection = await connectDatabase(config);
  client = connection.client;
  await connection.db.collection('users').insertOne({
    name: name.trim(), phone, passwordHash: await hashPassword(password), role: 'admin', createdAt: new Date()
  });
  console.log('Đã tạo tài khoản quản trị.');
} catch (error) {
  console.error(error.code === 11000 ? 'Không thể tạo tài khoản: số điện thoại đã tồn tại.' : 'Không thể tạo tài khoản quản trị.');
  process.exitCode = 1;
} finally {
  if (client) await client.close();
}
