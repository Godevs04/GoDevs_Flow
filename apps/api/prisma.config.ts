import { defineConfig } from 'prisma/config';

// The CLI reads the repo's .env (the API itself is started with --env-file). Migrations run as the
// schema owner (DATABASE_MIGRATE_URL); the app connects as the restricted role in DATABASE_URL so that
// row-level security applies to it. Locally both may point at the same database with different users.
try {
  process.loadEnvFile(new URL('../../.env', import.meta.url));
} catch {
  /* no .env: rely on the environment */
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
