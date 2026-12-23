# GoDevsFlow API. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t godevsflow-api .
FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter @godevsflow/api...
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @godevsflow/api build \
 && pnpm --filter @godevsflow/api deploy --prod --legacy /out \
 && cp -r apps/api/dist /out/dist \
 && cp apps/api/openapi.json /out/openapi.json \
 && cp -r apps/api/prisma apps/api/prisma.config.ts /out/ \
 && mkdir -p /out/scripts && cp apps/api/scripts/apply-rls.mjs /out/scripts/ \
 && cp -r apps/api/setup /out/setup

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=4000 BUSINESS_TIMEZONE=Asia/Kolkata
WORKDIR /app
COPY --from=build /out /app
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s CMD node -e "fetch('http://127.0.0.1:4000/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Migrations (run before the API, e.g. the compose `migrate` service or a release job):
#   node_modules/.bin/prisma migrate deploy && node scripts/apply-rls.mjs
CMD ["node", "--enable-source-maps", "dist/server.js"]
