import { MongoClient } from 'mongodb';

export async function connectDatabase(config) {
  const client = new MongoClient(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
  try {
    await client.connect();
    const db = client.db(config.database);
    await db.command({ ping: 1 });
    await Promise.all([
      db.collection('users').createIndex({ phone: 1 }, { unique: true }),
      db.collection('sessions').createIndex({ tokenHash: 1 }, { unique: true }),
      db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection('harvests').createIndex({ status: 1, harvestDate: 1 }),
      db.collection('harvests').createIndex({ farmerId: 1, harvestDate: 1 }),
      db.collection('harvests').createIndex({ merchantId: 1, status: 1, harvestDate: 1 }),
      db.collection('harvests').createIndex({ farmerId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } }),
      db.collection('trips').createIndex({ status: 1, departureAt: 1 }),
      db.collection('trips').createIndex({ driverId: 1, departureAt: -1 }),
      db.collection('trips').createIndex({ 'bookings.farmerId': 1, departureAt: -1 }),
      db.collection('driverVerification').createIndex({ driverId: 1 }, { unique: true })
    ]);
    return { client, db };
  } catch (error) {
    await client.close();
    throw error;
  }
}
