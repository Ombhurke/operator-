# ==============================================================================
# Multi-Stage Production Dockerfile for Tractor Seva Full-Stack Web App
# ==============================================================================

# --- Stage 1: Build Frontend ---
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend

ARG VITE_GOOGLE_CLIENT_ID=""
ARG VITE_BACKEND_URL=""
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
ENV VITE_BACKEND_URL=$VITE_BACKEND_URL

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
ENV LOG_TO_CONSOLE=true

RUN npm install -g pnpm

# Install backend production dependencies
COPY backend/package.json ./backend/
WORKDIR /app/backend
RUN pnpm install --prod

# Copy backend source
COPY backend/ ./

# Copy built frontend static assets into backend public dir (served by server.js)
COPY --from=frontend-builder /app/frontend/dist ./public/

# Copy frontend locale bundles so fresh databases seed translations on first boot
COPY frontend/src/locales ./locales/

# Ensure writable runtime directories exist
RUN mkdir -p /app/backend/logs /app/backend/uploads

EXPOSE 5000

# Health check for AWS ALB / ECS / Docker
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:5000/healthz || exit 1

CMD ["node", "server.js"]
