#!/usr/bin/env bash
# Chặn file nhạy cảm bị git track (D-131): `.env*` (trừ `.env.example`), file SQLite (`.db`, `.sqlite`,
# kèm `-journal`/`-wal`/`-shm`), khoá và chứng chỉ (`.pem`, `.key`, `.p12`, `.pfx`).
# Dùng: scripts/ci/check-tracked-files.sh [thư mục repo, mặc định "."]
set -euo pipefail

repo="${1:-.}"
sensitive='(^|/)\.env(\..+)?$|\.(db|sqlite|sqlite3)(-journal|-wal|-shm)?$|\.(pem|key|p12|pfx)$'
allowed='(^|/)\.env\.example$'

bad="$(git -C "$repo" ls-files | grep -E "$sensitive" | grep -vE "$allowed" || true)"
if [ -n "$bad" ]; then
  echo "check-tracked-files: các file sau không được commit:" >&2
  printf '%s\n' "$bad" | sed 's/^/  /' >&2
  exit 1
fi
echo "check-tracked-files: OK ($(git -C "$repo" ls-files | wc -l | tr -d ' ') file đang track)"
