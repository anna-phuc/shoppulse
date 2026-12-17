# syntax=docker/dockerfile:1
# Server ShopPulse cho production (T22A, D-115). Build context là GỐC repo:
#   docker build -f apps/server/Dockerfile -t shoppulse-server .
# .dockerignore ở gốc là danh sách cho phép: chỉ manifest, lockfile, apps/server và packages.

ARG NODE_IMAGE=node:26-trixie-slim

# ---------- build: cài deps (biên dịch better-sqlite3), build tsup, gom deps production ----------
FROM ${NODE_IMAGE} AS build
# better-sqlite3 là module native: có thể không có bản prebuilt cho ABI Node 26 (D-016).
# openssl để Prisma nhận đúng nền tảng khi tải schema-engine.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
# Node ≥ 25 không còn kèm corepack: cài đúng phiên bản pnpm của `packageManager`.
RUN npm install -g pnpm@12.29.0
WORKDIR /repo
COPY . .
# Chỉ server và các package workspace nó cần. postinstall chạy `prisma generate`.
RUN pnpm install --frozen-lockfile --filter @shoppulse/server...
RUN pnpm --filter @shoppulse/server build
# node_modules chỉ có `dependencies` (prisma CLI nằm ở đây để chạy migrate lúc khởi động).
# --ignore-scripts: postinstall `prisma generate` của server không chạy được trong /out (tsconfig kế
# thừa @shoppulse/config, là devDependency) và cũng không cần (client đã bundle vào dist). Cờ này bỏ
# luôn script của dependency, nên chạy lại riêng script build của better-sqlite3 (binary native) và
# @prisma/engines (tải schema-engine cho `migrate deploy`).
RUN pnpm --filter @shoppulse/server deploy --prod --ignore-scripts /out \
 && cd /out && pnpm rebuild better-sqlite3 @prisma/engines
# Lỗi sớm ngay lúc build nếu module native hoặc schema-engine không có trong bản deploy. Cả hai là
# dependency gián tiếp (qua adapter và prisma), nên resolve từ thư mục hoist của pnpm.
RUN cd /out/node_modules/.pnpm/node_modules \
 && node -e "const Db = require('better-sqlite3'); new Db(':memory:').close(); console.log('better-sqlite3 OK')" \
 && ls @prisma/engines | grep '^schema-engine-'

# ---------- runtime: không toolchain, không devDependencies ----------
FROM ${NODE_IMAGE} AS runtime
# schema-engine (prisma migrate deploy) cần openssl/libssl. util-linux (setpriv) có sẵn trong image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PORT=4000 \
    DATABASE_URL=file:/data/shoppulse.db
WORKDIR /app
# Allowlist: chỉ những gì cần để migrate + seed + chạy server.
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/apps/server/prisma/schema.prisma ./prisma/schema.prisma
COPY --from=build /repo/apps/server/prisma/migrations ./prisma/migrations
COPY --from=build /repo/apps/server/prisma.config.ts ./prisma.config.ts
# prisma.config.ts import file này để resolve đường dẫn SQLite.
COPY --from=build /repo/apps/server/src/db/sqlite-url.ts ./src/db/sqlite-url.ts
COPY --chmod=755 apps/server/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# /data: thư mục SQLite (gắn volume ở đây trên Railway).
RUN mkdir -p /data && chown node:node /data
EXPOSE 4000
# Bắt đầu bằng root chỉ để chown volume, rồi entrypoint hạ quyền xuống user `node`.
ENTRYPOINT ["docker-entrypoint.sh"]
