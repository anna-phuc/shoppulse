#!/bin/sh
# Khởi động production (T22A, D-115): migrate → seed nếu DB trống → start.
# - Lỗi ở bước nào cũng dừng container với mã khác 0 (set -e), không chạy server trên DB dở dang.
# - Volume do nền tảng gắn thường thuộc root: chown thư mục chứa DB rồi chạy lại script này
#   dưới user `node`; code app không bao giờ chạy bằng root.
set -eu

DB_DIR=/data

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DB_DIR"
  chown node:node "$DB_DIR"
  exec setpriv --reuid=node --regid=node --init-groups -- "$0" "$@"
fi

cd /app
node node_modules/prisma/build/index.js migrate deploy
node dist/seed-if-empty.js
# exec: node là PID 1, nhận SIGTERM và tắt êm (simulator → socket → Prisma).
exec node dist/index.js
