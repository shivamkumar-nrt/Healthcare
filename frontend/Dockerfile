# Frontend Dockerfile — Next.js 16 standalone build
#
# NEXT_PUBLIC_* values are inlined into the browser bundle by `next build`,
# so they must be build args. Runtime-only env vars (BACKEND_INTERNAL_URL,
# ROOT_DOMAIN, etc.) are supplied through docker compose `environment:`.

ARG NODE_IMAGE=node:22-alpine

# ── 1. Install dependencies ─────────────────────────────────────────────
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ── 2. Build ─────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS build
WORKDIR /app

# Build-time public env vars (baked into the client JS bundle)
ARG NEXT_PUBLIC_ROOT_DOMAIN
ARG NEXT_PUBLIC_RSA_PUBLIC_KEY
ARG NEXT_PUBLIC_TENANT_OPD_ONLY=false
ARG NEXT_PUBLIC_DEMO_LOGIN_TENANTS=
ARG NEXT_PUBLIC_DEMO_LOGIN_ACCOUNTS=
ARG NEXT_PUBLIC_PHARMACY_TERMINAL_PATH=/pharmacy

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN test -n "$NEXT_PUBLIC_ROOT_DOMAIN" \
      || { echo "NEXT_PUBLIC_ROOT_DOMAIN build arg is required" >&2; exit 1; }; \
    test -n "$NEXT_PUBLIC_RSA_PUBLIC_KEY" \
      || { echo "NEXT_PUBLIC_RSA_PUBLIC_KEY build arg is required" >&2; exit 1; }; \
    npm run build

# ── 3. Production runner ─────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3005 \
    HOSTNAME=0.0.0.0

COPY --from=build /app/public ./public
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static

USER node
EXPOSE 3005

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3005/login || exit 1

CMD ["node", "server.js"]
