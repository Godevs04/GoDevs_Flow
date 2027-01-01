import { createServer } from 'node:http';
import { config } from './config';
import { connectDb, disconnectDb, missingInDb } from './db/client';
import { missingText } from './db/expected';
import { createApp, logger } from './app';
import { syncModuleCatalog } from './modules/platform/catalog-sync';
import { attachRealtime, closeRealtime } from './realtime';
import { startJobs, stopJobs } from './lib/jobs/queue';
import { startGstRules } from './lib/gst-rules';
import { closeRedis } from './lib/redis';
import { onlinePayment } from './modules/platform/payment-adapters';
import { registerCoreSchedules } from './modules/jobs/schedules';

async function main() {
  await connectDb(config.DATABASE_URL);
  // Before anything is written. A host such as Render then keeps the version that runs; a server that starts anyway would fail at the counter.
  const missing = await missingInDb();
  if (missing.length && config.isProd) throw new Error(missingText(missing));
  if (missing.length) logger.error(missingText(missing));
  await syncModuleCatalog();
  await startGstRules((err) => logger.error({ err }, 'GST rules not read again; the last ones stay'));
  const server = createServer(createApp());
  server.requestTimeout = 30_000;
  server.headersTimeout = 35_000;
  // A host's proxy reuses idle connections. Node closes them after 5 seconds, and a request sent at that moment is lost.
  server.keepAliveTimeout = 120_000;
  attachRealtime(server);
  // Background jobs: BullMQ on Redis when REDIS_URL is set, in-process otherwise.
  registerCoreSchedules();
  const pay = onlinePayment();
  if (!pay.ready || pay.test) logger.warn({ problem: pay.problem }, pay.ready ? 'online payment runs with a TEST key: no real money' : 'online payment is off');
  await startJobs();
  if (config.DOCUMENT_STORAGE === 's3' && !config.S3_ENDPOINT) logger.error('S3_ENDPOINT is not set: photos and files cannot be stored. Enter the address of the Sevalla bucket');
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
