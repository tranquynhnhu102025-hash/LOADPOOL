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
      db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    ]);
    return { client, db };
  } catch (error) {
    await client.close();
    throw error;
  }
}
