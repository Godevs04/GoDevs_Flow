# GoDevsFlow API. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t godevsflow-api .
#   docker build -f apps/api/Dockerfile --target ops -t godevsflow-ops .     (backup and restore, see scripts/ops-backup.mjs)
FROM node:22-bookworm-slim AS build
# Prisma picks its migration program by the OpenSSL version it finds, so both stages need the same one.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
# The API's postinstall runs this file; it does nothing until the schema is there.
COPY apps/api/scripts/maybe-generate.mjs apps/api/scripts/
RUN pnpm install --frozen-lockfile --filter @godevsflow/api...
COPY packages/shared packages/shared
COPY apps/api apps/api
# `deploy` copies the package with its production dependencies. The lines after it leave only what runs. The last one
# stops the build when Prisma's migration program is missing.
RUN pnpm --filter @godevsflow/api build \
 && pnpm --filter @godevsflow/api deploy --prod --legacy /out \
 && rm -rf /out/src /out/test /out/dist \
 && cp -r apps/api/dist /out/dist \
 && test -f /out/openapi.json && test -f /out/prisma/rls.sql && test -f /out/scripts/apply-rls.mjs && test -f /out/setup/catalogue.example.json \
 && ls /out/node_modules/.pnpm/@prisma+engines@*/node_modules/@prisma/engines/schema-engine-*

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/* \
 && install -d -o node -g node /var/lib/godevsflow/documents
ENV NODE_ENV=production PORT=4000 BUSINESS_TIMEZONE=Asia/Kolkata
WORKDIR /app
COPY --from=build /out /app

# Backup and restore: the API's packages plus PostgreSQL 18's own tools (they also read 17), age (encryption) and rclone (copy elsewhere).
FROM runtime AS ops
RUN apt-get update && apt-get install -y --no-install-recommends age postgresql-common rclone \
 && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
 && apt-get install -y --no-install-recommends postgresql-client-18 \
 && rm -rf /var/lib/apt/lists/*
COPY scripts/db-backup.mjs scripts/ops-backup.mjs /app/ops/
USER node
ENTRYPOINT ["node", "ops/ops-backup.mjs"]
CMD ["help"]

# Last, so that a build without --target gives the API.
FROM runtime AS api
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Migrations (run before the API, e.g. the compose `migrate` service or a release job):
#   node_modules/.bin/prisma migrate deploy && node scripts/apply-rls.mjs
CMD ["node", "--enable-source-maps", "dist/server.js"]
