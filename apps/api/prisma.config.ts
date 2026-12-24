import { defineConfig } from 'prisma/config';

// The CLI reads apps/api/.env, then the repo's .env (the API itself is started with --env-file). Migrations run as the
// schema owner (DATABASE_MIGRATE_URL); the app connects as the restricted role in DATABASE_URL so that
// row-level security applies to it. Locally both may point at the same database with different users.
for (const file of ['.env', '../../.env']) {
  try {
    process.loadEnvFile(new URL(file, import.meta.url)); // never replaces a value that is already set
  } catch {
    /* no such file: rely on the environment */
  }
}

export default defineConfig({
  schema: 'prisma/schema',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: process.env.DATABASE_MIGRATE_URL ?? process.env.DATABASE_URL ?? '',
    // Only needed by `migrate dev` and `migrate diff --from-migrations` (CI drift check).
    ...(process.env.SHADOW_DATABASE_URL ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL } : {}),
  },
});
