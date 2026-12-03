import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { ObjectId } from 'mongodb';
import { hashPassword, verifyPassword, publicRoles, publicUser, newToken, tokenHash } from './security.js';

export function createApp({ db, origins = [], production = false }) {
  const app = express();
  app.disable('x-powered-by');
  if (production) app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin(origin, callback) { callback(null, !origin || origins.includes(origin)); } }));
  app.use(express.json({ limit: '16kb' }));
  const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false });
  const users = db.collection('users');
  const sessions = db.collection('sessions');
  const harvests = db.collection('harvests');

  app.get('/health', async (_req, res, next) => {
    try { await db.command({ ping: 1 }); res.json({ status: 'ok' }); } catch (error) { next(error); }
  });

  app.post('/api/auth/register', authLimit, async (req, res, next) => {
    try {
      const { name, phone, password, role } = req.body || {};
      if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 100 ||
          typeof phone !== 'string' || !/^0[0-9]{9}$/.test(phone) ||
          typeof password !== 'string' || password.length < 12 || password.length > 128 ||
          !publicRoles.includes(role)) return res.status(400).json({ error: 'Thông tin đăng ký không hợp lệ.' });
      const user = { name: name.trim(), phone, passwordHash: await hashPassword(password), role, createdAt: new Date() };
      const result = await users.insertOne(user);
      return res.status(201).json({ user: publicUser({ ...user, _id: result.insertedId }) });
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ error: 'Không thể đăng ký với thông tin này.' });
      return next(error);
    }
  });

  app.post('/api/auth/login', authLimit, async (req, res, next) => {
    try {
      const { phone, password } = req.body || {};
      if (typeof phone !== 'string' || !/^0[0-9]{9}$/.test(phone) || typeof password !== 'string' || password.length > 128) {
        return res.status(400).json({ error: 'Thông tin đăng nhập không hợp lệ.' });
      }
      const user = await users.findOne({ phone });
      if (!user || !await verifyPassword(password, user.passwordHash)) return res.status(401).json({ error: 'Số điện thoại hoặc mật khẩu không đúng.' });
      const token = newToken();
      const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
      await sessions.insertOne({ userId: user._id, tokenHash: tokenHash(token), expiresAt });
      res.set('Cache-Control', 'no-store');
      return res.json({ token, expiresAt, user: publicUser(user) });
    } catch (error) { return next(error); }
  });

  async function authenticate(req, res, next) {
    try {
      const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.get('authorization') || '');
      if (!match) return res.status(401).json({ error: 'Cần đăng nhập.' });
      const session = await sessions.findOne({ tokenHash: tokenHash(match[1]), expiresAt: { $gt: new Date() } });
      if (!session || !ObjectId.isValid(session.userId)) return res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ.' });
      const user = await users.findOne({ _id: session.userId });
      if (!user) return res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ.' });
      req.user = user;
      req.sessionHash = tokenHash(match[1]);
      return next();
    } catch (error) { return next(error); }
  }
  function requireRole(...allowed) {
    return (req, res, next) => allowed.includes(req.user.role) ? next() : res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này.' });
  }
  app.get('/api/auth/me', authenticate, (req, res) => { res.set('Cache-Control', 'no-store').json({ user: publicUser(req.user) }); });
  app.post('/api/auth/logout', authenticate, async (req, res, next) => {
    try { await sessions.deleteOne({ tokenHash: req.sessionHash }); res.status(204).end(); } catch (error) { next(error); }
  });
  app.get('/api/harvests', authenticate, requireRole('farmer', 'merchant', 'admin'), async (req, res, next) => {
    try {
      const query = req.user.role === 'farmer' ? { farmerId: req.user._id } : { status: 'available' };
      const items = await harvests.find(query, { projection: { crop: 1, quantityKg: 1, location: 1, harvestDate: 1, status: 1, createdAt: 1 } }).sort({ harvestDate: 1, _id: 1 }).limit(100).toArray();
      res.set('Cache-Control', 'no-store').json({ items: items.map(item => ({ id: String(item._id), crop: item.crop, quantityKg: item.quantityKg, location: item.location, harvestDate: item.harvestDate, status: item.status })) });
    } catch (error) { next(error); }
  });
  app.post('/api/harvests', authenticate, requireRole('farmer'), async (req, res, next) => {
    try {
      const { crop, quantityKg, location, harvestDate } = req.body || {};
      const dateValid = typeof harvestDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(harvestDate) && !Number.isNaN(Date.parse(harvestDate)) && new Date(harvestDate).toISOString().slice(0, 10) === harvestDate;
      if (typeof crop !== 'string' || crop.trim().length < 2 || crop.trim().length > 80 ||
          typeof location !== 'string' || location.trim().length < 2 || location.trim().length > 120 ||
          !Number.isSafeInteger(quantityKg) || quantityKg < 1 || quantityKg > 1000000 || !dateValid ||
          harvestDate < new Date().toISOString().slice(0, 10)) return res.status(400).json({ error: 'Vui lòng nhập loại hàng, nơi thu hoạch, số kg và ngày thu hoạch hợp lệ.' });
      const item = { crop: crop.trim(), quantityKg, location: location.trim(), harvestDate, farmerId: req.user._id, status: 'available', createdAt: new Date() };
      const result = await harvests.insertOne(item);
      res.status(201).json({ item: { id: String(result.insertedId), crop: item.crop, quantityKg: item.quantityKg, location: item.location, harvestDate: item.harvestDate, status: item.status } });
    } catch (error) { next(error); }
  });
  app.post('/api/harvests/:id/reserve', authenticate, requireRole('merchant'), async (req, res, next) => {
    try {
      if (!/^[0-9a-f]{24}$/i.test(req.params.id)) return res.status(400).json({ error: 'Mã nguồn hàng không hợp lệ.' });
      const result = await harvests.updateOne({ _id: new ObjectId(req.params.id), status: 'available' }, { $set: { status: 'reserved', merchantId: req.user._id, reservedAt: new Date() } });
      if (!result.modifiedCount) return res.status(409).json({ error: 'Nguồn hàng không còn sẵn để giữ chỗ.' });
      res.json({ status: 'reserved', message: 'Đã ghi nhận giữ chỗ; hai bên cần xác nhận giao dịch.' });
    } catch (error) { next(error); }
  });
  app.get('/api/admin/users', authenticate, requireRole('admin'), async (_req, res, next) => {
    try {
      const records = await users.find({}, { projection: { name: 1, role: 1 } }).limit(100).toArray();
      res.set('Cache-Control', 'no-store').json({ users: records.map(publicUser) });
    } catch (error) { next(error); }
  });
  app.use((_req, res) => res.status(404).json({ error: 'Không tìm thấy đường dẫn.' }));
  app.use((error, _req, res, _next) => {
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Dữ liệu JSON không hợp lệ.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Dữ liệu quá lớn.' });
    console.error('Lỗi xử lý yêu cầu:', error.name);
    return res.status(500).json({ error: 'Đã xảy ra lỗi máy chủ.' });
  });
  return app;
}
