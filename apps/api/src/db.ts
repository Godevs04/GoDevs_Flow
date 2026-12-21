import mongoose from 'mongoose';
import { ALL_MODELS } from './models';
import './models/business';
import './models/industry';
import './models/finance';
import './models/quotation';
import './models/dispatch';
import './models/hotel';
import './models/healthcare';
import './models/salon';
import './models/customization';
import './models/education';
import './models/realestate';
// --- jobs package ---
import './models/jobs';
// ---- SaaS billing & platform operations (platform work package) ----
import './models/platform-billing';

mongoose.set('strictQuery', true);
// Never let Mongoose silently create indexes in production at runtime; `syncIndexes` runs via the migrate step.
mongoose.set('autoIndex', process.env.NODE_ENV !== 'production');

export async function connectDb(uri: string, dbName?: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, maxPoolSize: 50, ...(dbName ? { dbName } : {}) });
  return mongoose.connection;
}

export async function syncIndexes() {
  for (const m of ALL_MODELS) await m.syncIndexes();
  // Business and industry models register themselves with Mongoose on import.
  const core = new Set<string>(ALL_MODELS.map((m) => m.modelName));
  for (const m of Object.values(mongoose.models)) {
    if (core.has(m.modelName)) continue;
    await m.createCollection().catch(() => undefined); // transactions cannot create collections on older servers
    await m.syncIndexes();
  }
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
