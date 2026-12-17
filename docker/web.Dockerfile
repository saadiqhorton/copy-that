# Copy That web: the static app, served by Caddy, which also routes /api to the server.
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=bind,source=docker/certs,target=/certs \
    if ls /certs/*.crt >/dev/null 2>&1; then export NODE_EXTRA_CA_CERTS=$(ls /certs/*.crt | head -1); fi; \
    npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM caddy:2-alpine
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
