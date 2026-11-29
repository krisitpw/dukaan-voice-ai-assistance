FROM node:24.22.1-bookworm-slim AS base
WORKDIR /app
RUN npm install --global pnpm@10.34.3
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM dependencies AS build
COPY . .
# Public origin only. Private credentials are generated/mounted at runtime.
ARG APP_PUBLIC_URL=http://localhost:3000
ENV NEXT_PUBLIC_SITE_URL=${APP_PUBLIC_URL}
ENV APP_PUBLIC_URL=${APP_PUBLIC_URL}
RUN pnpm build

FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/runtime && chown node:node /app/runtime \
    && ln -s /app/runtime/.env.local /app/.env.local
USER node
EXPOSE 3000
ENTRYPOINT ["sh", "docker/entrypoint.sh"]
