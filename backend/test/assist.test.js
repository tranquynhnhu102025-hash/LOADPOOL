import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { mountAssistRoutes } from '../src/assist.js';

test('dịch vụ hỗ trợ không tự đặt chuyến và chỉ trả dữ liệu được kiểm tra', async t => {
  const app = express(); app.use(express.json());
  let role = 'farmer';
  const authenticate = (req, _res, next) => { req.user = { _id: 'test', role }; next(); };
  const requireRole = (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : res.sendStatus(403);
  const calls = [];
  const request = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('openai')) return { ok: true, async json() { return { text: 'Chở 500 ký xoài' }; } };
    if (url.includes('anthropic')) return { ok: true, async json() { return { content: [{ type: 'tool_use', name: 'draft', input: { crop: 'xoài', quantityKg: 500, storage: null, admin: true } }] }; } };
    return { ok: true, async json() { return { routes: [{ distanceMeters: 105000, duration: '7200s' }] }; } };
  };
  mountAssistRoutes(app, { authenticate, requireRole, request, env: { OPENAI_API_KEY: 'test', ANTHROPIC_API_KEY: 'test', ANTHROPIC_MODEL: 'test', GOOGLE_MAPS_API_KEY: 'test' } });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  let response = await fetch(base + '/api/assist/voice', { method: 'POST', headers: { 'Content-Type': 'audio/webm' }, body: 'audio' });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).draft, { crop: 'xoài', quantityKg: 500 });
  response = await fetch(base + '/api/assist/distance', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ origin: 'Long An', destination: 'TP.HCM' }) });
  assert.equal((await response.json()).distanceMeters, 105000);
  role = 'merchant';
  response = await fetch(base + '/api/assist/voice', { method: 'POST', headers: { 'Content-Type': 'audio/webm' }, body: 'audio' });
  assert.equal(response.status, 403);
  assert.equal(calls.length, 3);
});
