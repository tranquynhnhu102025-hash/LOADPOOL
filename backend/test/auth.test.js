import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { ObjectId } from 'mongodb';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/security.js';

function memoryDatabase() {
  const data = { users: [], sessions: [] };
  function matches(item, query) {
    return Object.entries(query).every(([key, value]) => {
      if (value && typeof value === 'object' && '$gt' in value) return item[key] > value.$gt;
      if (value instanceof ObjectId) return value.equals(item[key]);
      return item[key] === value;
    });
  }
  return {
    data,
    async command() { return { ok: 1 }; },
    collection(name) {
      return {
        async insertOne(doc) {
          if (name === 'users' && data.users.some(user => user.phone === doc.phone)) throw Object.assign(new Error('duplicate'), { code: 11000 });
          const _id = new ObjectId(); data[name].push({ ...doc, _id }); return { insertedId: _id };
        },
        async findOne(query) { return data[name].find(item => matches(item, query)) || null; },
        async deleteOne(query) { const index = data[name].findIndex(item => matches(item, query)); if (index >= 0) data[name].splice(index, 1); },
        async updateOne(query, update) {
          const item = data[name].find(row => matches(row, query));
          if (!item) return { modifiedCount: 0 };
          Object.assign(item, update.$set);
          for (const [key, value] of Object.entries(update.$inc || {})) item[key] = (item[key] || 0) + value;
          return { modifiedCount: 1 };
        },
        find(_query, options) {
          assert.deepEqual(options.projection, { name: 1, role: 1 });
          return { limit() { return { async toArray() { return data[name].map(({ _id, name, role }) => ({ _id, name, role })); } }; } };
        }
      };
    }
  };
}

test('đăng ký, đăng nhập, phân quyền admin và thu hồi phiên', async t => {
  const db = memoryDatabase();
  const app = createApp({ db, origins: ['https://example.vercel.app'] });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(path, method = 'GET', body, token) {
    const response = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  }
  const credentials = { name: 'Nông dân', phone: '0901234567', password: 'mat-khau-dai-123', role: 'farmer' };
  const allowed = await fetch(base + '/health', { headers: { Origin: 'https://example.vercel.app' } });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://example.vercel.app');
  const disallowed = await fetch(base + '/health', { headers: { Origin: 'https://other.example' } });
  assert.equal(disallowed.headers.get('access-control-allow-origin'), null);
  assert.equal((await request('/api/admin/users')).status, 401);
  assert.equal((await request('/api/auth/register', 'POST', { ...credentials, role: 'admin' })).status, 400);
  const registration = await request('/api/auth/register', 'POST', credentials);
  assert.equal(registration.status, 201);
  assert.deepEqual(Object.keys(registration.body.user).sort(), ['id', 'name', 'role']);
  assert.notEqual(db.data.users[0].passwordHash, credentials.password);
  assert.equal((await request('/api/auth/login', 'POST', { phone: credentials.phone, password: 'wrong' })).status, 401);
  const login = await request('/api/auth/login', 'POST', credentials);
  assert.equal(login.status, 200);
  assert.equal((await request('/api/admin/users', 'GET', undefined, login.body.token)).status, 403);
  assert.equal((await request('/api/auth/me', 'GET', undefined, login.body.token)).body.user.role, 'farmer');
  await db.collection('users').insertOne({ name: 'Quản trị', phone: '0909999999', role: 'admin', passwordHash: await hashPassword('mat-khau-admin-123') });
  const admin = await request('/api/auth/login', 'POST', { phone: '0909999999', password: 'mat-khau-admin-123' });
  const list = await request('/api/admin/users', 'GET', undefined, admin.body.token);
  assert.equal(list.status, 200);
  assert.equal(list.body.users.length, 2);
  assert.deepEqual(Object.keys(list.body.users[0]).sort(), ['id', 'name', 'role']);
  assert.equal((await request('/api/auth/logout', 'POST', undefined, login.body.token)).status, 204);
  assert.equal((await request('/api/auth/me', 'GET', undefined, login.body.token)).status, 401);
  db.data.sessions[0].expiresAt = new Date(0);
  assert.equal((await request('/api/auth/me', 'GET', undefined, admin.body.token)).status, 401);
});

test('đổi mật khẩu yêu cầu mật khẩu cũ và thu hồi mọi phiên cũ', async t => {
  const db = memoryDatabase();
  const server = createApp({ db }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function call(path, body, token) {
    const response = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  const oldPassword = 'mat-khau-cu-12345', newPassword = 'mat-khau-moi-12345';
  await call('/api/auth/register', { name: 'Nông dân', phone: '0901234567', password: oldPassword, role: 'farmer' });
  const first = await call('/api/auth/login', { phone: '0901234567', password: oldPassword });
  const second = await call('/api/auth/login', { phone: '0901234567', password: oldPassword });
  assert.equal((await call('/api/auth/password', { currentPassword: 'khong-dung', newPassword }, first.body.token)).status, 401);
  assert.equal((await call('/api/auth/password', { currentPassword: oldPassword, newPassword }, first.body.token)).status, 200);
  for (const token of [first.body.token, second.body.token]) {
    const response = await fetch(base + '/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 401);
  }
  assert.equal((await call('/api/auth/login', { phone: '0901234567', password: oldPassword })).status, 401);
  assert.equal((await call('/api/auth/login', { phone: '0901234567', password: newPassword })).status, 200);
});
