# ==========================================
# 1. Build Stage
# ==========================================
FROM node:20-alpine AS builder

# Prisma's engines need OpenSSL, which the Alpine image does not include
RUN apk add --no-cache openssl

WORKDIR /app

# Copy package files
COPY package*.json ./
COPY prisma ./prisma/

# Install dependencies
RUN npm ci

# Copy source code
COPY . .

# Generate Prisma client and build NestJS app
RUN npx prisma generate
RUN npm run build

# ==========================================
# 2. Production Stage
# ==========================================
FROM node:20-alpine AS runner

# Prisma's engines need OpenSSL at runtime too (migrate deploy, query engine)
RUN apk add --no-cache openssl

WORKDIR /app

ENV NODE_ENV=production

# Copy built artifacts & dependencies
COPY package*.json ./
COPY prisma ./prisma/
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

# Maintenance scripts (npm run listings:import, review:chat, sms:check)
COPY --from=builder /app/tsconfig.json ./
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/src ./src

# Create uploads directory
RUN mkdir -p uploads

EXPOSE 3000

# Apply reviewed, version-controlled migrations (prisma/migrations) before starting.
# For a database that existed before migrations were tracked, baseline it once first:
#   npx prisma migrate resolve --applied 0_init   (see DEPLOYMENT.md)
# Set RUN_MIGRATIONS=false to skip.
CMD ["sh", "-c", "if [ \"$RUN_MIGRATIONS\" != \"false\" ]; then npx prisma migrate deploy || exit 1; fi; exec node dist/main.js"]
