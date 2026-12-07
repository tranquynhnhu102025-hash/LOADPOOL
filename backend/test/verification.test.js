import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { ObjectId } from 'mongodb';
import { createApp } from '../src/app.js';

test('yêu cầu xác minh chỉ dành cho tài xế và không tự được duyệt', async t => {
  const driver = { _id: new ObjectId(), role: 'driver' };
  const farmer = { _id: new ObjectId(), role: 'farmer' };
  const driverToken = 'a'.repeat(43), farmerToken = 'b'.repeat(43);
  let record;
  const db = { collection(name) {
    if (name === 'sessions') return { async findOne(query) { return { userId: query.tokenHash === (await import('../src/security.js')).tokenHash(driverToken) ? driver._id : farmer._id }; } };
    if (name === 'users') return { async findOne(query) { return query._id.equals(driver._id) ? driver : farmer; } };
    if (name === 'driverVerification') return {
      async findOne() { return record || null; },
      async updateOne(_filter, update) { record ||= update.$setOnInsert; }
    };
    return {};
  } };
  const server = createApp({ db }).listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function call(method, token) {
    const response = await fetch(base + '/api/driver-verification', { method, headers: { Authorization: 'Bearer ' + token } });
    return { status: response.status, body: await response.json() };
  }
  assert.equal((await call('GET', driverToken)).body.status, 'not_requested');
  assert.equal((await call('POST', farmerToken)).status, 403);
  assert.equal((await call('POST', driverToken)).body.status, 'pending');
  assert.equal((await call('POST', driverToken)).body.status, 'pending');
  assert.deepEqual(Object.keys(record).sort(), ['createdAt', 'driverId', 'status']);
});
