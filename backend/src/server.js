import { readConfig } from './config.js';
import { connectDatabase } from './db.js';
import { createApp } from './app.js';

try {
  const config = readConfig();
  const { client, db } = await connectDatabase(config);
  const server = createApp({ db, origins: config.origins, production: config.production }).listen(config.port, '0.0.0.0', () => {
    console.log(`LOADPOOL API đang chạy trên cổng ${config.port}`);
  });
  async function shutdown() {
    server.close(async () => { await client.close(); process.exit(0); });
  }
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
} catch (error) {
  console.error('Không thể khởi động API:', error.name, error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[ẩn URI]'));
  process.exitCode = 1;
}
