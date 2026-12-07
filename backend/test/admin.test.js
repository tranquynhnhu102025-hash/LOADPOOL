import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { ObjectId } from 'mongodb';
import { createApp } from '../src/app.js';
import { tokenHash } from '../src/security.js';

test('chỉ admin xem yêu cầu chờ và dữ liệu trả về không chứa thông tin nhạy cảm', async t => {
  const admin = { _id: new ObjectId(), role: 'admin' };
  const farmer = { _id: new ObjectId(), role: 'farmer' };
  const driver = { _id: new ObjectId(), role: 'driver', name: 'Tài xế', phone: 'secret', passwordHash: 'secret' };
  const adminToken = 'a'.repeat(43), farmerToken = 'b'.repeat(43);
  const db = { collection(name) {
    if (name === 'sessions') return { async findOne(query) { return { userId: query.tokenHash === tokenHash(adminToken) ? admin._id : farmer._id }; } };
    if (name === 'users') return {
      async findOne(query) { return query._id.equals(admin._id) ? admin : farmer; },
      find(_query, options) { assert.deepEqual(options.projection, { name: 1 }); return { async toArray() { return [driver]; } }; }
    };
    if (name === 'driverVerification') return { find() { return { sort() { return { limit() { return { async toArray() { return [{ driverId: driver._id, status: 'pending', createdAt: new Date('2026-01-01') }]; } }; } }; } }; } };
    return {};
  } };
  const server = createApp({ db }).listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/admin/driver-verifications';
  const forbidden = await fetch(base, { headers: { Authorization: 'Bearer ' + farmerToken } });
  assert.equal(forbidden.status, 403);
  const response = await fetch(base, { headers: { Authorization: 'Bearer ' + adminToken } });
  assert.equal(response.status, 200);
  const { requests } = await response.json();
  assert.deepEqual(Object.keys(requests[0]).sort(), ['createdAt', 'driverId', 'name', 'status']);
});
