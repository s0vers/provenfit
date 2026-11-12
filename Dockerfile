# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --store-dir /pnpm/store
COPY . .
RUN pnpm build
# Next does not trace the embedding runtime, which loads its native library by a computed path. Collect what it
# needs at run time: its code, the package it depends on, and the library for this platform only (it ships five).
RUN arch="$(node -p process.arch)" \
  && from="$(echo node_modules/.pnpm/onnxruntime-node@*/node_modules)" \
  && mkdir -p /runtime/onnxruntime-node/bin/napi-v6/linux \
  && cp -rL "$from/onnxruntime-common" /runtime/ \
  && cp -r "$from/onnxruntime-node/package.json" "$from/onnxruntime-node/dist" /runtime/onnxruntime-node/ \
  && cp -r "$from/onnxruntime-node/bin/napi-v6/linux/$arch" /runtime/onnxruntime-node/bin/napi-v6/linux/

# Only the traced server and its static files reach this stage: no node_modules, no build cache, no TypeScript.
FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=7586 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /runtime ./node_modules
# The list of company job boards, read from disk when the boards are first loaded.
COPY --from=build --chown=node:node /app/data ./data
# The embedding model's weights download here on first use. Compose mounts a volume so they survive a rebuild.
RUN mkdir .cache && chown node:node .cache
USER node
EXPOSE 7586
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:7586/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server.js"]
