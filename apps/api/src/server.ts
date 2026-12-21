import { createServer } from 'node:http';
import { config } from './config';
import { connectDb, disconnectDb, syncIndexes } from './db';
import { createApp, logger } from './app';
import { syncModuleCatalog } from './modules/platform/catalog-sync';
import { attachRealtime, closeRealtime } from './realtime';
import { startJobs, stopJobs } from './lib/jobs/queue';
import { closeRedis } from './lib/redis';
import { registerCoreSchedules } from './modules/jobs/schedules';

async function main() {
  await connectDb(config.MONGODB_URI, config.MONGO_DB_NAME);
  await syncIndexes();
  await syncModuleCatalog();
  const server = createServer(createApp());
  server.requestTimeout = 30_000;
  server.headersTimeout = 35_000;
  attachRealtime(server);
  // Background jobs: BullMQ on Redis when REDIS_URL is set, in-process otherwise.
  registerCoreSchedules();
  await startJobs();
  server.listen(config.PORT, () => logger.info({ port: config.PORT, mode: config.DEPLOYMENT_MODE }, 'GoDevsFlow API listening'));

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'shutting down');
    void closeRealtime();
    server.close(() => {
      void (async () => {
        // Stop taking jobs and let running ones finish before the database goes away.
        await stopJobs().catch((err: unknown) => logger.error({ err }, 'job shutdown failed'));
        await closeRedis();
        await disconnectDb();
        process.exit(0);
      })();
    });
    setTimeout(() => process.exit(1), 15_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
