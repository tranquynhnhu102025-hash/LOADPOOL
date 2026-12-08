import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { ObjectId } from 'mongodb';
import { hashPassword, verifyPassword, publicRoles, publicUser, newToken, tokenHash } from './security.js';
import { mountAssistRoutes } from './assist.js';

export function vietnamDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const value = type => parts.find(part => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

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
      await sessions.insertOne({ userId: user._id, tokenHash: tokenHash(token), passwordVersion: user.passwordVersion || 0, expiresAt });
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
      if ((session.passwordVersion || 0) !== (user.passwordVersion || 0)) return res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ.' });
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
  app.post('/api/auth/password', authLimit, authenticate, async (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      if (typeof currentPassword !== 'string' || currentPassword.length > 128 ||
          typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 128) {
        return res.status(400).json({ error: 'Mật khẩu mới phải có từ 12 đến 128 ký tự.' });
      }
      if (!await verifyPassword(currentPassword, req.user.passwordHash)) {
        return res.status(401).json({ error: 'Mật khẩu hiện tại không đúng.' });
      }
      if (currentPassword === newPassword) return res.status(400).json({ error: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
      const passwordHash = await hashPassword(newPassword);
      const result = await users.updateOne(
        { _id: req.user._id, passwordHash: req.user.passwordHash },
        { $set: { passwordHash }, $inc: { passwordVersion: 1 } }
      );
      if (!result.modifiedCount) return res.status(409).json({ error: 'Mật khẩu đã thay đổi. Vui lòng đăng nhập lại.' });
      res.set('Cache-Control', 'no-store').json({ message: 'Đã đổi mật khẩu. Vui lòng đăng nhập lại trên các thiết bị.' });
    } catch (error) { next(error); }
  });
  app.get('/api/harvests', authenticate, requireRole('farmer', 'merchant', 'admin'), async (req, res, next) => {
    try {
      let query = req.user.role === 'farmer' ? { farmerId: req.user._id }
        : req.user.role === 'merchant' ? { $or: [{ status: 'available' }, { status: 'reserved', merchantId: req.user._id }] }
        : { status: 'available' };
      if (req.query.cursor !== undefined) {
        const cursor = typeof req.query.cursor === 'string' && /^(\d{4}-\d{2}-\d{2}):([0-9a-f]{24})$/i.exec(req.query.cursor);
        if (!cursor || Number.isNaN(Date.parse(cursor[1])) || new Date(cursor[1]).toISOString().slice(0, 10) !== cursor[1]) return res.status(400).json({ error: 'Vị trí danh sách không hợp lệ.' });
        query = { $and: [query, { $or: [{ harvestDate: { $gt: cursor[1] } }, { harvestDate: cursor[1], _id: { $gt: new ObjectId(cursor[2]) } }] }] };
      }
      const records = await harvests.find(query, { projection: { crop: 1, quantityKg: 1, location: 1, harvestDate: 1, status: 1, merchantId: 1, createdAt: 1 } }).sort({ harvestDate: 1, _id: 1 }).limit(101).toArray();
      const items = records.slice(0, 100);
      const last = items.at(-1);
      const nextCursor = records.length > 100 ? last.harvestDate + ':' + String(last._id) : null;
      res.set('Cache-Control', 'no-store').json({ items: items.map(item => ({ id: String(item._id), crop: item.crop, quantityKg: item.quantityKg, location: item.location, harvestDate: item.harvestDate, status: item.status, reservedByMe: req.user.role === 'merchant' && item.merchantId?.equals(req.user._id) === true })), nextCursor });
    } catch (error) { next(error); }
  });
  app.post('/api/harvests', authenticate, requireRole('farmer'), async (req, res, next) => {
    try {
      const { crop, quantityKg, location, harvestDate } = req.body || {};
      const requestId = req.get('Idempotency-Key');
      if (requestId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) return res.status(400).json({ error: 'Mã yêu cầu không hợp lệ.' });
      const dateValid = typeof harvestDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(harvestDate) && !Number.isNaN(Date.parse(harvestDate)) && new Date(harvestDate).toISOString().slice(0, 10) === harvestDate;
      if (typeof crop !== 'string' || crop.trim().length < 2 || crop.trim().length > 80 ||
          typeof location !== 'string' || location.trim().length < 2 || location.trim().length > 120 ||
          !Number.isSafeInteger(quantityKg) || quantityKg < 1 || quantityKg > 1000000 || !dateValid) return res.status(400).json({ error: 'Vui lòng nhập loại hàng, nơi thu hoạch, số kg và ngày thu hoạch hợp lệ.' });
      const existing = requestId ? await harvests.findOne({ farmerId: req.user._id, requestId }) : null;
      if (existing) {
        if (existing.crop !== crop.trim() || existing.quantityKg !== quantityKg || existing.location !== location.trim() || existing.harvestDate !== harvestDate) return res.status(409).json({ error: 'Mã yêu cầu đã được dùng với thông tin khác.' });
        return res.status(200).json({ item: { id: String(existing._id), crop: existing.crop, quantityKg: existing.quantityKg, location: existing.location, harvestDate: existing.harvestDate, status: existing.status } });
      }
      if (harvestDate < vietnamDate()) return res.status(400).json({ error: 'Ngày thu hoạch không được ở trong quá khứ.' });
      const item = { crop: crop.trim(), quantityKg, location: location.trim(), harvestDate, farmerId: req.user._id, status: 'available', createdAt: new Date() };
      if (requestId) item.requestId = requestId;
      let result;
      try { result = await harvests.insertOne(item); }
      catch (error) {
        if (error.code !== 11000 || !requestId) throw error;
        const duplicate = await harvests.findOne({ farmerId: req.user._id, requestId });
        if (!duplicate || duplicate.crop !== item.crop || duplicate.quantityKg !== quantityKg || duplicate.location !== item.location || duplicate.harvestDate !== harvestDate) return res.status(409).json({ error: 'Mã yêu cầu đã được dùng với thông tin khác.' });
        return res.status(200).json({ item: { id: String(duplicate._id), crop: duplicate.crop, quantityKg: duplicate.quantityKg, location: duplicate.location, harvestDate: duplicate.harvestDate, status: duplicate.status } });
      }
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
  app.get('/api/admin/driver-verifications', authenticate, requireRole('admin'), async (_req, res, next) => {
    try {
      const entries = await db.collection('driverVerification').find({ status: 'pending' }, { projection: { driverId: 1, status: 1, createdAt: 1 } }).sort({ createdAt: 1, _id: 1 }).limit(100).toArray();
      const drivers = await users.find({ _id: { $in: entries.map(entry => entry.driverId) }, role: 'driver' }, { projection: { name: 1 } }).toArray();
      const names = new Map(drivers.map(driver => [String(driver._id), driver.name]));
      res.set('Cache-Control', 'no-store').json({ requests: entries.filter(entry => names.has(String(entry.driverId))).map(entry => ({ driverId: String(entry.driverId), name: names.get(String(entry.driverId)), status: entry.status, createdAt: entry.createdAt })) });
    } catch (error) { next(error); }
  });
  app.get('/api/driver-verification', authenticate, requireRole('driver'), async (req, res, next) => {
    try {
      const entry = await db.collection('driverVerification').findOne({ driverId: req.user._id });
      res.set('Cache-Control', 'no-store').json({ status: entry?.status || 'not_requested' });
    } catch (error) { next(error); }
  });
  app.post('/api/driver-verification', authenticate, requireRole('driver'), async (req, res, next) => {
    try {
      await db.collection('driverVerification').updateOne({ driverId: req.user._id }, { $setOnInsert: { driverId: req.user._id, status: 'pending', createdAt: new Date() } }, { upsert: true });
      const entry = await db.collection('driverVerification').findOne({ driverId: req.user._id });
      res.json({ status: entry.status });
    } catch (error) { next(error); }
  });
  const trips = db.collection('trips');
  const fields = ['origin', 'destination', 'crop', 'storage'];
  const normalize = value => typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi') : '';
  const tripView = (trip, user) => ({
    id: String(trip._id), origin: trip.origin, destination: trip.destination, crop: trip.crop,
    storage: trip.storage, departureAt: trip.departureAt, capacityKg: trip.capacityKg,
    remainingKg: trip.remainingKg, status: trip.status || 'open',
    history: (trip.history || []).map(entry => ({ status: entry.status, at: entry.at })),
    myBookedKg: trip.bookings?.find(booking => booking.farmerId.equals(user._id))?.quantityKg || 0,
    myBookingStatus: trip.bookings?.find(booking => booking.farmerId.equals(user._id)) ? (trip.bookings.find(booking => booking.farmerId.equals(user._id)).status || 'pending') : null,
    myBookingUpdatedAt: (() => { const booking = trip.bookings?.find(item => item.farmerId.equals(user._id)); return booking?.updatedAt || booking?.bookedAt || null; })(),
    ...(user.role === 'driver' && trip.driverId.equals(user._id) ? { bookings: (trip.bookings || []).map(booking => ({ farmerId: String(booking.farmerId), quantityKg: booking.quantityKg, status: booking.status || 'pending', updatedAt: booking.updatedAt || booking.bookedAt || null })) } : {})
  });
  app.get('/api/trips', authenticate, async (req, res, next) => {
    try {
      const query = req.user.role === 'driver' ? { driverId: req.user._id } : { status: { $in: ['open', null] }, departureAt: { $gt: new Date() }, remainingKg: { $gt: 0 } };
      for (const key of fields) {
        const value = req.query[key];
        if (value === undefined || value === '') continue;
        if (typeof value !== 'string' || value.length > 120 || !normalize(value)) return res.status(400).json({ error: 'Điều kiện tìm chuyến không hợp lệ.' });
        query[key + 'Key'] = { $regex: normalize(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') };
      }
      if (req.query.quantityKg !== undefined && req.query.quantityKg !== '') {
        const quantity = Number(req.query.quantityKg);
        if (typeof req.query.quantityKg !== 'string' || !/^\d+$/.test(req.query.quantityKg) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) return res.status(400).json({ error: 'Số kg không hợp lệ.' });
        query.remainingKg = { $gte: quantity };
      }
      if (req.query.from !== undefined || req.query.to !== undefined) {
        if (typeof req.query.from !== 'string' || typeof req.query.to !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(req.query.from) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(req.query.to)) return res.status(400).json({ error: 'Ngày tìm kiếm không hợp lệ.' });
        const from = new Date(req.query.from), to = new Date(req.query.to);
        if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from || to - from > 90000000) return res.status(400).json({ error: 'Ngày tìm kiếm không hợp lệ.' });
        query.departureAt = { $gte: from > new Date() ? from : new Date(), $lt: to };
      }
      const projection = req.user.role === 'driver' ? {} : { origin: 1, destination: 1, crop: 1, storage: 1, departureAt: 1, capacityKg: 1, remainingKg: 1, status: 1, history: 1, driverId: 1, bookings: { $elemMatch: { farmerId: req.user._id } } };
      const records = await trips.find(query, { projection }).sort({ departureAt: 1 }).limit(100).toArray();
      res.set('Cache-Control', 'no-store').json({ trips: records.map(trip => tripView(trip, req.user)) });
    } catch (error) { next(error); }
  });
  app.get('/api/trips/mine', authenticate, async (req, res, next) => {
    try {
      const query = req.user.role === 'driver' ? { driverId: req.user._id } : req.user.role === 'admin' ? {} : { 'bookings.farmerId': req.user._id };
      const projection = req.user.role === 'driver' ? {} : { origin: 1, destination: 1, crop: 1, storage: 1, departureAt: 1, capacityKg: 1, remainingKg: 1, status: 1, history: 1, driverId: 1, bookings: { $elemMatch: { farmerId: req.user._id } } };
      const records = await trips.find(query, { projection }).sort({ departureAt: -1 }).limit(100).toArray();
      res.set('Cache-Control', 'no-store').json({ trips: records.map(trip => tripView(trip, req.user)) });
    } catch (error) { next(error); }
  });
  app.post('/api/trips', authenticate, requireRole('driver'), async (req, res, next) => {
    try {
      const input = req.body || {};
      if (fields.some(key => !normalize(input[key]) || input[key].length > 120) ||
          !Number.isSafeInteger(input.capacityKg) || input.capacityKg < 1 || input.capacityKg > 100000 ||
          typeof input.departureAt !== 'string' || !/(?:Z|[+-]\d\d:\d\d)$/.test(input.departureAt) ||
          !(new Date(input.departureAt) > new Date()) || normalize(input.origin) === normalize(input.destination)) {
        return res.status(400).json({ error: 'Kiểm tra tuyến đường, mặt hàng, cách bảo quản, tải trọng và giờ khởi hành.' });
      }
      const trip = { driverId: req.user._id, capacityKg: input.capacityKg, remainingKg: input.capacityKg, departureAt: new Date(input.departureAt), status: 'open', bookings: [], createdAt: new Date() };
      for (const key of fields) { trip[key] = input[key].trim(); trip[key + 'Key'] = normalize(input[key]); }
      const result = await trips.insertOne(trip);
      return res.status(201).json({ trip: tripView({ ...trip, _id: result.insertedId }, req.user) });
    } catch (error) { return next(error); }
  });
  app.post('/api/trips/:id/book', authenticate, requireRole('farmer'), async (req, res, next) => {
    try {
      const input = req.body || {};
      if (!/^[0-9a-f]{24}$/i.test(req.params.id) || fields.some(key => !normalize(input[key]) || input[key].length > 120) ||
          !Number.isSafeInteger(input.quantityKg) || input.quantityKg < 1 || input.quantityKg > 100000) return res.status(400).json({ error: 'Thông tin đặt chỗ không hợp lệ.' });
      const query = { _id: new ObjectId(req.params.id), status: { $in: ['open', null] }, departureAt: { $gt: new Date() }, remainingKg: { $gte: input.quantityKg }, 'bookings.farmerId': { $ne: req.user._id } };
      for (const key of fields) query[key + 'Key'] = normalize(input[key]);
      const now = new Date();
      const updated = await trips.findOneAndUpdate(query, { $inc: { remainingKg: -input.quantityKg }, $push: { bookings: { farmerId: req.user._id, quantityKg: input.quantityKg, status: 'pending', bookedAt: now, updatedAt: now } } }, { returnDocument: 'after' });
      if (!updated) return res.status(409).json({ error: 'Chuyến không còn phù hợp, không đủ chỗ hoặc bạn đã đặt. Vui lòng kiểm tra lại.' });
      return res.status(201).json({ trip: tripView(updated, req.user) });
    } catch (error) { return next(error); }
  });
  app.post('/api/trips/:id/bookings/:farmerId/decision', authenticate, requireRole('driver'), async (req, res, next) => {
    try {
      if (!/^[0-9a-f]{24}$/i.test(req.params.id) || !/^[0-9a-f]{24}$/i.test(req.params.farmerId) || !['accepted', 'rejected'].includes(req.body?.decision)) return res.status(400).json({ error: 'Yêu cầu không hợp lệ.' });
      const id = new ObjectId(req.params.id), farmerId = new ObjectId(req.params.farmerId);
      const trip = await trips.findOne({ _id: id, driverId: req.user._id });
      const booking = trip?.bookings?.find(item => item.farmerId.equals(farmerId) && (!item.status || item.status === 'pending'));
      if (!booking) return res.status(409).json({ error: 'Yêu cầu không còn chờ xác nhận.' });
      const filter = { _id: id, driverId: req.user._id, status: { $in: ['open', null] }, bookings: { $elemMatch: { farmerId, status: { $in: ['pending', null] } } } };
      const update = { $set: { 'bookings.$.status': req.body.decision, 'bookings.$.updatedAt': new Date() } };
      if (req.body.decision === 'rejected') update.$inc = { remainingKg: booking.quantityKg };
      const result = await trips.updateOne(filter, update);
      if (!result.modifiedCount) return res.status(409).json({ error: 'Yêu cầu đã thay đổi.' });
      res.json({ status: req.body.decision });
    } catch (error) { next(error); }
  });
  app.post('/api/trips/:id/cancel-booking', authenticate, requireRole('farmer'), async (req, res, next) => {
    try {
      if (!/^[0-9a-f]{24}$/i.test(req.params.id)) return res.status(400).json({ error: 'Mã chuyến không hợp lệ.' });
      const id = new ObjectId(req.params.id);
      const trip = await trips.findOne({ _id: id });
      const booking = trip?.bookings?.find(item => item.farmerId.equals(req.user._id) && (!item.status || item.status === 'pending'));
      if (!booking) return res.status(409).json({ error: 'Chỉ có thể hủy yêu cầu đang chờ xác nhận.' });
      const result = await trips.updateOne({ _id: id, status: { $in: ['open', null] }, bookings: { $elemMatch: { farmerId: req.user._id, status: { $in: ['pending', null] } } } }, { $set: { 'bookings.$.status': 'cancelled', 'bookings.$.updatedAt': new Date() }, $inc: { remainingKg: booking.quantityKg } });
      if (!result.modifiedCount) return res.status(409).json({ error: 'Yêu cầu đã thay đổi.' });
      res.json({ status: 'cancelled' });
    } catch (error) { next(error); }
  });
  app.post('/api/trips/:id/status', authenticate, requireRole('driver'), async (req, res, next) => {
    try {
      const transitions = { pickup: 'open', transit: 'pickup', completed: 'transit' };
      const target = req.body?.status;
      if (!/^[0-9a-f]{24}$/i.test(req.params.id) || !Object.hasOwn(transitions, target)) return res.status(400).json({ error: 'Trạng thái không hợp lệ.' });
      const filter = { _id: new ObjectId(req.params.id), driverId: req.user._id, status: target === 'pickup' ? { $in: ['open', null] } : transitions[target] };
      if (target === 'pickup') {
        filter.bookings = { $not: { $elemMatch: { status: { $in: ['pending', null] } } }, $elemMatch: { status: 'accepted' } };
      }
      const result = await trips.updateOne(filter, { $set: { status: target }, $push: { history: { status: target, at: new Date() } } });
      if (!result.modifiedCount) return res.status(409).json({ error: 'Không thể cập nhật. Hãy xác nhận yêu cầu đang chờ và kiểm tra trạng thái chuyến.' });
      res.json({ status: target });
    } catch (error) { next(error); }
  });
  mountAssistRoutes(app, { authenticate, requireRole });
  app.use((_req, res) => res.status(404).json({ error: 'Không tìm thấy đường dẫn.' }));
  app.use((error, _req, res, _next) => {
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Dữ liệu JSON không hợp lệ.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Dữ liệu quá lớn.' });
    console.error('Lỗi xử lý yêu cầu:', error.name);
    return res.status(500).json({ error: 'Đã xảy ra lỗi máy chủ.' });
  });
  return app;
}
