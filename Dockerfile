# syntax=docker/dockerfile:1

# ---------- Client build. Its output is the same on every platform. ----------
FROM --platform=$BUILDPLATFORM node:26-alpine AS client
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY shared shared
COPY client client
RUN npm run build

# ---------- Server dependencies, without development tools ----------
FROM node:26-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev -w shared -w server --no-audit --no-fund

# ---------- Runtime. Node runs the TypeScript directly. ----------
FROM node:26-alpine
WORKDIR /app/server
# The proxy reaches the container from a private address, not from loopback.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    TRUST_PROXY=loopback,uniquelocal
COPY --from=dependencies /app/node_modules /app/node_modules
COPY package.json /app/
COPY shared /app/shared
COPY server/package.json ./
COPY server/drizzle drizzle
COPY server/scripts scripts
COPY server/src src
COPY --from=client /app/client/dist /app/client/dist
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=2s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/auth/providers`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# exec makes Node the main process, so that it receives the stop signal.
CMD ["sh", "-c", "node scripts/migrate.ts && exec node src/index.ts"]
