# syntax=docker/dockerfile:1
#
# Pharmacy terminal image. Build and run it as the `pharmacy` service of the
# repo-root docker-compose.yml, which supplies the build args and the runtime
# environment.
#
# NEXT_PUBLIC_* values are inlined into the browser bundle by `next build`, so
# they are build args and changing one means rebuilding the image. Nothing
# secret belongs in them: build args are visible in the image history.

ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund

FROM ${NODE_IMAGE} AS build
WORKDIR /app
# Root domain the tenant is read from (`<tenant>.<root domain>`).
ARG NEXT_PUBLIC_ROOT_DOMAIN
# Public key the login form encrypts credentials with; pairs with the backend's private key.
ARG NEXT_PUBLIC_RSA_PUBLIC_KEY
# Path the app is mounted under on its host, e.g. /pharmacy. Empty serves it at the root.
ARG NEXT_PUBLIC_BASE_PATH=
# Where sign-out sends the operator: an explicit EMR origin, or the port the EMR
# is served on for this same host (443 behind a TLS reverse proxy).
ARG NEXT_PUBLIC_EMR_ORIGIN=
ARG NEXT_PUBLIC_EMR_PORT=
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT_STANDALONE=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN test -n "$NEXT_PUBLIC_ROOT_DOMAIN" || { echo "NEXT_PUBLIC_ROOT_DOMAIN build arg is required" >&2; exit 1; }; \
    test -n "$NEXT_PUBLIC_RSA_PUBLIC_KEY" || { echo "NEXT_PUBLIC_RSA_PUBLIC_KEY build arg is required" >&2; exit 1; }; \
    npm run build

FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ARG NEXT_PUBLIC_BASE_PATH=
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3020 \
    HOSTNAME=0.0.0.0 \
    APP_BASE_PATH=${NEXT_PUBLIC_BASE_PATH}
# Files stay root-owned and the process runs as `node`, so the app cannot
# rewrite its own code. The only writable path is the tmpfs cache compose mounts.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
USER node
EXPOSE 3020
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:3020${APP_BASE_PATH}/login" || exit 1
CMD ["node", "server.js"]
