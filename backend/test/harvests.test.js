import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { ObjectId } from 'mongodb';
import { createApp } from '../src/app.js';
import { tokenHash } from '../src/security.js';

test('chỉ nông dân đăng, thương lái giữ chỗ một lần và không lộ dữ liệu riêng', async t => {
  const farmer = { _id: new ObjectId(), role: 'farmer', name: 'Nông dân' };
  const merchant = { _id: new ObjectId(), role: 'merchant', name: 'Thương lái' };
  const other = { _id: new ObjectId(), role: 'merchant', name: 'Thương lái khác' };
  const tokens = ['a'.repeat(43), 'b'.repeat(43), 'c'.repeat(43)];
  const users = [farmer, merchant, other];
  const sessions = users.map((user, i) => ({ userId: user._id, tokenHash: tokenHash(tokens[i]), expiresAt: new Date(Date.now() + 60000) }));
  const harvests = [];
  const same = (a, b) => a instanceof ObjectId && b instanceof ObjectId ? a.equals(b) : a === b;
  const matches = (item, query) => Object.entries(query).every(([key, value]) => key === '$or' ? value.some(part => matches(item, part)) : value && value.$gt ? item[key] > value.$gt : same(item[key], value));
  const db = { collection(name) {
    const rows = { users, sessions, harvests }[name];
    return {
      async findOne(query) { return rows.find(row => matches(row, query)) || null; },
      async insertOne(value) { const _id = new ObjectId(); rows.push({ ...value, _id }); return { insertedId: _id }; },
      find(query) { return { sort() { return { limit() { return { async toArray() { return rows.filter(row => matches(row, query)); } }; } }; } }; },
      async updateOne(query, change) { const row = rows.find(item => matches(item, query)); if (!row) return { modifiedCount: 0 }; Object.assign(row, change.$set); return { modifiedCount: 1 }; }
    };
  }, async command() { return { ok: 1 }; } };
  const server = createApp({ db }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function call(path, method, token, body) {
    const response = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json() };
  }
  const sample = { crop: 'Xoài', quantityKg: 500, location: 'Long An', harvestDate: '2099-01-01' };
  assert.equal((await call('/api/harvests', 'POST', tokens[1], sample)).status, 403);
  assert.equal((await call('/api/harvests', 'POST', tokens[0], { ...sample, harvestDate: '2099-02-30' })).status, 400);
  const created = await call('/api/harvests', 'POST', tokens[0], sample);
  assert.equal(created.status, 201);
  const list = await call('/api/harvests', 'GET', tokens[1]);
  assert.equal(list.body.items.length, 1);
  assert.equal('farmerId' in list.body.items[0], false);
  const path = '/api/harvests/' + created.body.item.id + '/reserve';
  assert.equal((await call(path, 'POST', tokens[0])).status, 403);
  const results = await Promise.all([call(path, 'POST', tokens[1]), call(path, 'POST', tokens[2])]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const winner = results[0].status === 200 ? 1 : 2;
  const loser = winner === 1 ? 2 : 1;
  const reserved = await call('/api/harvests', 'GET', tokens[winner]);
  assert.equal(reserved.body.items[0].reservedByMe, true);
  assert.equal((await call('/api/harvests', 'GET', tokens[loser])).body.items.length, 0);
  assert.equal((await call('/api/harvests', 'GET', tokens[0])).body.items[0].status, 'reserved');
});
