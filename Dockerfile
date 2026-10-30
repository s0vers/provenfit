# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# The worker runs the TypeScript in lib/ through scripts/ts-hooks.mjs, which needs typescript for the .tsx files.
RUN npm run build && cp -r node_modules/typescript /tmp/typescript && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=7586 HOSTNAME=0.0.0.0
# The local embedding model downloads into .cache/models on first use; compose mounts a volume there.
RUN mkdir -p .cache && chown node:node .cache
COPY --from=build /app/package.json /app/next.config.ts ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/public ./public
COPY --from=build /app/data/ats-boards ./data/ats-boards
COPY --from=build /tmp/typescript ./node_modules/typescript
COPY --from=build /app/lib ./lib
COPY --from=build /app/scripts/ts-register.mjs /app/scripts/ts-hooks.mjs /app/scripts/worker.mjs ./scripts/
COPY --from=build --chown=node:node /app/.next ./.next
USER node
EXPOSE 7586
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:7586/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node_modules/.bin/next", "start"]
