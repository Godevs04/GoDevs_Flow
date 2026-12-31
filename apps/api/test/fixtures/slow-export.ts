/** A server that takes up one export and never finishes it. The test kills it. Arguments: business, run. */
import { config } from '../../src/config';
import { connectDb } from '../../src/db/client';
import { enqueue } from '../../src/lib/jobs/queue';
import { defineTrackedJob } from '../../src/modules/jobs/runs.service';

const [organizationId, runId] = process.argv.slice(2);
defineTrackedJob<object>('test.slow', {
  parse: () => ({}), permissions: () => [], label: () => 'Slow export',
  run: async (_i, ctx) => {
    await ctx.progress(40);
    console.log('working');
    setInterval(() => undefined, 1_000);
    return new Promise(() => undefined);
  },
});
await connectDb(config.DATABASE_URL);
await enqueue('job.run', { organizationId, runId });
