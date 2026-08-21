# ==============================================================================
# Multi-Stage Production Dockerfile for Tractor Seva Full-Stack Web App
# ==============================================================================

# --- Stage 1: Build Frontend ---
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend

RUN npm install -g pnpm

COPY frontend/package.json ./
RUN pnpm install --frozen-lockfile || pnpm install

COPY frontend/ ./
RUN pnpm run build

# --- Stage 2: Production Server ---
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=5000

RUN npm install -g pnpm

# Install backend dependencies
COPY backend/package.json ./backend/
WORKDIR /app/backend
RUN pnpm install --prod

# Copy backend source
COPY backend/ ./

# Copy built frontend static assets into backend public dir
COPY --from=frontend-builder /app/frontend/dist ./public/

EXPOSE 5000

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:5000/healthz || exit 1

CMD ["node", "server.js"]
