import { createServer } from 'node:http';
import { config } from './config';
import { connectDb, disconnectDb, syncIndexes } from './db';
import { createApp, logger } from './app';
import { syncModuleCatalog } from './modules/platform/catalog-sync';
import { attachRealtime, closeRealtime } from './realtime';
import { startWorkflowWorker } from './modules/customization/workflow.service';

async function main() {
  await connectDb(config.MONGODB_URI);
  await syncIndexes();
  await syncModuleCatalog();
  const server = createServer(createApp());
  server.requestTimeout = 30_000;
  server.headersTimeout = 35_000;
  attachRealtime(server);
  startWorkflowWorker();
  server.listen(config.PORT, () => logger.info({ port: config.PORT, mode: config.DEPLOYMENT_MODE }, 'GoDevsFlow API listening'));

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    void closeRealtime();
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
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
