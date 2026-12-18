import mongoose from 'mongoose';
import { ALL_MODELS } from './models';

mongoose.set('strictQuery', true);
// Never let Mongoose silently create indexes in production at runtime; `syncIndexes` runs via the migrate step.
mongoose.set('autoIndex', process.env.NODE_ENV !== 'production');

export async function connectDb(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, maxPoolSize: 50 });
  return mongoose.connection;
}

export async function syncIndexes() {
  for (const m of ALL_MODELS) await m.syncIndexes();
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
