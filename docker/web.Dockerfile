# syntax=docker/dockerfile:1
# Image Admin hoặc Customer (Next.js `next start`) cho docker-compose (T22, D-130). Build context là GỐC repo:
#   docker build -f docker/web.Dockerfile --build-arg APP=admin -t shoppulse-admin .
# Ignore file riêng: docker/web.Dockerfile.dockerignore (BuildKit dùng nó thay cho .dockerignore gốc).
# Không cần sửa apps/*: không dùng `output: 'standalone'`; runtime là `pnpm deploy --prod` của app + `.next`.

ARG NODE_IMAGE=node:26-trixie-slim

# ---------- build: cài deps của app (và workspace packages nó dùng), next build ----------
FROM ${NODE_IMAGE} AS build
ARG APP
RUN case "$APP" in admin|customer) ;; *) echo "APP phải là admin hoặc customer (nhận: '$APP')" >&2; exit 1 ;; esac
# Node ≥ 25 không còn kèm corepack: cài đúng phiên bản pnpm của `packageManager` (như image server, D-115).
RUN npm install -g pnpm@12.29.0
WORKDIR /repo
COPY . .
# `next build` tự đọc `.env*` của app: lọt vào đây là nhúng URL của máy dev vào bundle. Ignore file đã loại,
# kiểm lại để Docker nào không áp dụng ignore file riêng thì build đỏ thay vì im lặng.
RUN found="$(find . -name '.env*' -not -path '*/node_modules/*')"; \
    if [ -n "$found" ]; then echo "Build context có file .env, dừng build:" >&2; echo "$found" >&2; exit 1; fi
RUN pnpm install --frozen-lockfile --filter "@shoppulse/${APP}..."
# NEXT_PUBLIC_* được nhúng lúc build. Trình duyệt gọi server qua cổng của máy host (localhost:4000), không qua
# tên service trong mạng compose. Đổi giá trị thì phải `docker compose build` lại.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ARG NEXT_PUBLIC_WS_URL=http://localhost:4000
ARG NEXT_PUBLIC_DEMO_TOOLS=false
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_WS_URL=${NEXT_PUBLIC_WS_URL} \
    NEXT_PUBLIC_DEMO_TOOLS=${NEXT_PUBLIC_DEMO_TOOLS} \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter "@shoppulse/${APP}" build
# node_modules chỉ có `dependencies` của app (workspace packages được chép vào). `.next/cache` không cần lúc chạy.
RUN pnpm --filter "@shoppulse/${APP}" deploy --prod /out \
 && rm -rf /out/.next \
 && cp -R "apps/${APP}/.next" /out/.next \
 && rm -rf /out/.next/cache

# ---------- runtime: không toolchain, không devDependencies, user `node` ----------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
# Gọi thẳng node (không qua shim sh của pnpm) để next là PID 1, nhận SIGTERM. Cổng lấy từ PORT.
CMD ["node", "node_modules/next/dist/bin/next", "start"]
