import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { ObjectId } from 'mongodb';
import { createApp } from '../src/app.js';
import { tokenHash } from '../src/security.js';

test('chỉ tài xế đăng chuyến; đặt đồng thời không vượt tải', async t => {
  const driver = { _id: new ObjectId(), role: 'driver' };
  const farmers = [{ _id: new ObjectId(), role: 'farmer' }, { _id: new ObjectId(), role: 'farmer' }];
  const users = [driver, ...farmers];
  const tokens = ['a'.repeat(43), 'b'.repeat(43), 'c'.repeat(43)];
  const sessions = users.map((user, index) => ({ userId: user._id, tokenHash: tokenHash(tokens[index]), expiresAt: new Date(Date.now() + 60000) }));
  let trip;
  const db = { collection(name) {
    if (name === 'users') return { async findOne(query) { return users.find(user => user._id.equals(query._id)); } };
    if (name === 'sessions') return { async findOne(query) { return sessions.find(session => session.tokenHash === query.tokenHash && session.expiresAt > query.expiresAt.$gt); } };
    if (name === 'trips') return {
      async insertOne(value) { trip = { ...value, _id: new ObjectId() }; return { insertedId: trip._id }; },
      async findOneAndUpdate(query, update) {
        if (!trip || !trip._id.equals(query._id) || trip.remainingKg < query.remainingKg.$gte ||
            trip.bookings.some(booking => booking.farmerId.equals(query['bookings.farmerId'].$ne)) ||
            ['originKey', 'destinationKey', 'cropKey', 'storageKey'].some(key => trip[key] !== query[key])) return null;
        trip.remainingKg += update.$inc.remainingKg; trip.bookings.push(update.$push.bookings); return trip;
      }
    };
    return {};
  } };
  const server = createApp({ db }).listen(0, '127.0.0.1');
  await once(server, 'listening'); t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function post(path, token, body) {
    const response = await fetch(base + path, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  const details = { origin: 'Long An', destination: 'TP.HCM', crop: 'Xoài', storage: 'Thoáng mát' };
  const offer = { ...details, capacityKg: 100, departureAt: '2099-01-01T00:00:00Z' };
  assert.equal((await post('/api/trips', tokens[1], offer)).status, 403);
  const created = await post('/api/trips', tokens[0], offer);
  assert.equal(created.status, 201);
  const path = '/api/trips/' + created.body.trip.id + '/book';
  assert.equal((await post(path, tokens[1], { ...details, crop: 'Sầu riêng', quantityKg: 20 })).status, 409);
  const results = await Promise.all(farmers.map((_, index) => post(path, tokens[index + 1], { ...details, quantityKg: 60 })));
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
  assert.equal(trip.remainingKg, 40);
  const winner = results.findIndex(result => result.status === 201);
  assert.ok(results[winner].body.trip.myBookingUpdatedAt);
  assert.equal((await post(path, tokens[winner + 1], { ...details, quantityKg: 20 })).status, 409);
  assert.equal(trip.remainingKg, 40);
});

test('điều kiện tìm chuyến được đưa vào truy vấn trước khi giới hạn kết quả', async t => {
  const user = { _id: new ObjectId(), role: 'farmer' };
  const token = 'd'.repeat(43);
  let filter;
  const db = { collection(name) {
    if (name === 'users') return { async findOne() { return user; } };
    if (name === 'sessions') return { async findOne() { return { userId: user._id, tokenHash: tokenHash(token) }; } };
    if (name === 'trips') return { find(query) { filter = query; return { sort() { return { limit(count) { assert.equal(count, 100); return { async toArray() { return []; } }; } }; } }; } };
    return {};
  } };
  const server = createApp({ db }).listen(0, '127.0.0.1');
  await once(server, 'listening'); t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const response = await fetch(base + '/api/trips?origin=Long%20An&crop=Xo%C3%A0i&quantityKg=250', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(response.status, 200);
  assert.equal(filter.originKey.$regex, 'long an');
  assert.equal(filter.cropKey.$regex, 'xoài');
  assert.equal(filter.remainingKg.$gte, 250);
  const bad = await fetch(base + '/api/trips?quantityKg=-1', { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(bad.status, 400);
});
