# GoDevsFlow web (static SPA behind Nginx, which also proxies /api to the API).
#   docker build -f apps/web/Dockerfile -t godevsflow-web .
FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @godevsflow/web...
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @godevsflow/web build

FROM nginx:1.27-alpine
COPY infrastructure/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 80
