# Copy That server: the open-source Convex backend plus this app's backend code,
# which the entrypoint pushes into it on every start.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# docker/certs/*.crt is only for builds behind a TLS-inspecting proxy; normally empty.
RUN --mount=type=bind,source=docker/certs,target=/certs \
    if ls /certs/*.crt >/dev/null 2>&1; then export NODE_EXTRA_CA_CERTS=$(ls /certs/*.crt | head -1); fi; \
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM ghcr.io/convex/convex-backend:latest
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY convex ./convex
COPY docker/bootstrap-jwks.mjs ./docker/bootstrap-jwks.mjs
COPY docker/server-entrypoint.sh /usr/local/bin/copy-that-server
WORKDIR /convex
ENTRYPOINT ["/usr/local/bin/copy-that-server"]
