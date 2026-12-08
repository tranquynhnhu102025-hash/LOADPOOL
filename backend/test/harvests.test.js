import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { ObjectId } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { createApp, vietnamDate } from '../src/app.js';
import { tokenHash } from '../src/security.js';

test('ngày thu hoạch được tính theo múi giờ Việt Nam', () => {
  assert.equal(vietnamDate(new Date('2026-12-07T17:30:00Z')), '2026-12-08');
  assert.equal(vietnamDate(new Date('2026-12-07T16:30:00Z')), '2026-12-07');
});

test('chỉ nông dân đăng, thương lái giữ chỗ một lần và không lộ dữ liệu riêng', async t => {
  const farmer = { _id: new ObjectId(), role: 'farmer', name: 'Nông dân' };
  const merchant = { _id: new ObjectId(), role: 'merchant', name: 'Thương lái' };
  const other = { _id: new ObjectId(), role: 'merchant', name: 'Thương lái khác' };
  const tokens = ['a'.repeat(43), 'b'.repeat(43), 'c'.repeat(43)];
  const users = [farmer, merchant, other];
  const sessions = users.map((user, i) => ({ userId: user._id, tokenHash: tokenHash(tokens[i]), expiresAt: new Date(Date.now() + 60000) }));
  const harvests = [];
  const same = (a, b) => a instanceof ObjectId && b instanceof ObjectId ? a.equals(b) : a === b;
  const matches = (item, query) => Object.entries(query).every(([key, value]) => {
    if (key === '$or') return value.some(part => matches(item, part));
    if (key === '$and') return value.every(part => matches(item, part));
    if (value?.$gt) {
      return value.$gt instanceof ObjectId ? item[key].toHexString() > value.$gt.toHexString() : item[key] > value.$gt;
    }
    return same(item[key], value);
  });
  const db = { collection(name) {
    const rows = { users, sessions, harvests }[name];
    return {
      async findOne(query) { return rows.find(row => matches(row, query)) || null; },
      async insertOne(value) {
        if (name === 'harvests' && value.requestId && rows.some(row => row.requestId === value.requestId && row.farmerId.equals(value.farmerId))) {
          throw Object.assign(new Error('duplicate'), { code: 11000 });
        }
        const _id = new ObjectId(); rows.push({ ...value, _id }); return { insertedId: _id };
      },
        find(query) { return { sort() { return { limit(count) { return { async toArray() { return rows.filter(row => matches(row, query)).sort((a, b) => a.harvestDate.localeCompare(b.harvestDate) || a._id.toHexString().localeCompare(b._id.toHexString())).slice(0, count); } }; } }; } }; },
      async updateOne(query, change) { const row = rows.find(item => matches(item, query)); if (!row) return { modifiedCount: 0 }; Object.assign(row, change.$set); return { modifiedCount: 1 }; }
    };
  }, async command() { return { ok: 1 }; } };
  const server = createApp({ db }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function call(path, method, token, body, extraHeaders = {}) {
    const response = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json() };
  }
  const sample = { crop: 'Xoài', quantityKg: 500, location: 'Long An', harvestDate: '2099-01-01' };
  assert.equal((await call('/api/harvests', 'POST', tokens[1], sample)).status, 403);
  assert.equal((await call('/api/harvests', 'POST', tokens[0], { ...sample, harvestDate: '2099-02-30' })).status, 400);
  const key = randomUUID();
  const [created, repeated] = await Promise.all([
    call('/api/harvests', 'POST', tokens[0], sample, { 'Idempotency-Key': key }),
    call('/api/harvests', 'POST', tokens[0], sample, { 'Idempotency-Key': key })
  ]);
  assert.deepEqual([created.status, repeated.status].sort(), [200, 201]);
  assert.equal(created.body.item.id, repeated.body.item.id);
  assert.equal((await call('/api/harvests', 'POST', tokens[0], { ...sample, quantityKg: 999 }, { 'Idempotency-Key': key })).status, 409);
  assert.equal((await call('/api/harvests', 'POST', tokens[0], sample, { 'Idempotency-Key': 'invalid' })).status, 400);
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
  assert.equal('merchantId' in reserved.body.items[0], false);
  assert.equal((await call('/api/harvests', 'GET', tokens[loser])).body.items.length, 0);
  assert.equal((await call('/api/harvests', 'GET', tokens[0])).body.items[0].status, 'reserved');
  assert.equal((await call(path, 'POST', tokens[winner])).status, 409);
  assert.equal((await call('/api/harvests', 'GET', tokens[winner])).body.items[0].reservedByMe, true);
  for (let i = 0; i < 105; i++) harvests.push({ _id: new ObjectId(), farmerId: farmer._id, crop: 'Xoài', quantityKg: 1, location: 'Long An', harvestDate: '2099-02-01', status: 'available' });
  const first = await call('/api/harvests', 'GET', tokens[0]);
  assert.equal(first.body.items.length, 100);
  assert.ok(first.body.nextCursor);
  const second = await call('/api/harvests?cursor=' + encodeURIComponent(first.body.nextCursor), 'GET', tokens[0]);
  assert.equal(second.body.items.length, 6);
  assert.equal(second.body.nextCursor, null);
  assert.equal(new Set([...first.body.items, ...second.body.items].map(item => item.id)).size, 106);
  assert.equal((await call('/api/harvests?cursor=bad', 'GET', tokens[0])).status, 400);
});
