/**
 * Imported first by the seed script, before config is parsed. The seed drives the real HTTP API
 * in-process, so it lifts the per-IP rate limits and silences request logging the way the test
 * environment does. Never applied when NODE_ENV=production (the seed refuses to run there anyway).
 */
if (process.env.NODE_ENV !== 'production') process.env.NODE_ENV = 'test';
export {};
