#!/usr/bin/env bash
# Smoke test cho `docker compose up` (T22, D-130). Chạy sau `docker compose up -d --wait`, từ gốc repo.
# Kiểm: 3 URL trả 200; CORS chỉ cho 2 origin; cookie refresh trên http://localhost là Lax, không Secure,
# không Partitioned; refresh chạy; JWT secret giữ khi tạo lại container server (refresh sau đó vẫn 200);
# log server không chứa JWT secret (cả container đầu lẫn container tạo lại); file secret quyền 600.
# Không in giá trị secret hay token nào.
# Dùng: docker/smoke.sh            (mặc định có bước tạo lại container server)
#       SKIP_RESTART=1 docker/smoke.sh
set -euo pipefail

API=http://localhost:4000
ADMIN=http://localhost:3000
CUSTOMER=http://localhost:3001
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
jar="$WORK/cookies.txt"
failures=0

pass() { printf '  OK    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; failures=$((failures + 1)); }

status_of() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

# next start có thể nhận request muộn hơn lúc container "running" vài giây: thử tối đa 60 s.
wait_200() {
  local url="$1" code=""
  for _ in $(seq 1 60); do
    code="$(status_of "$url" || true)"
    [ "$code" = 200 ] && break
    sleep 1
  done
  if [ "$code" = 200 ]; then pass "GET $url → 200"; else fail "GET $url → $code"; fi
}

# Giá trị header (không phân biệt hoa thường) trong file header của curl.
header_value() { grep -i "^$2:" "$1" | head -n 1 | cut -d' ' -f2- | tr -d '\r' || true; }

preflight_acao() {
  local origin="$1" headers="$WORK/preflight.txt"
  curl -s -o /dev/null -D "$headers" -X OPTIONS "$API/auth/refresh" \
    -H "Origin: $origin" -H 'Access-Control-Request-Method: POST' \
    -H 'Access-Control-Request-Headers: content-type'
  header_value "$headers" access-control-allow-origin
}

refresh_status() {
  curl -s -o /dev/null -w '%{http_code}' -b "$jar" -c "$jar" -X POST "$API/auth/refresh" \
    -H "Origin: $CUSTOMER" -H 'Content-Type: application/json' --data '{"audience":"customer"}'
}

echo "Smoke docker compose (D-130):"

wait_200 "$API/health"
wait_200 "$ADMIN/admin/login"
wait_200 "$CUSTOMER/login"

for origin in "$ADMIN" "$CUSTOMER"; do
  acao="$(preflight_acao "$origin")"
  if [ "$acao" = "$origin" ]; then pass "CORS cho $origin"; else fail "CORS cho $origin: '$acao'"; fi
done
acao="$(preflight_acao https://evil.example)"
if [ -z "$acao" ]; then pass "CORS chặn https://evil.example"; else fail "CORS mở cho https://evil.example"; fi

# Tài khoản khách demo công khai (seed, README).
login_headers="$WORK/login.txt"
code="$(curl -s -o "$WORK/login.json" -w '%{http_code}' -D "$login_headers" -c "$jar" -X POST "$API/auth/login" \
  -H "Origin: $CUSTOMER" -H 'Content-Type: application/json' \
  --data '{"email":"khach@shoppulse.dev","password":"Khach@12345","audience":"customer"}')"
if [ "$code" = 200 ]; then pass "POST /auth/login (khách demo) → 200"; else fail "POST /auth/login → $code"; fi

cookie="$(grep -i '^set-cookie: sp_refresh=' "$login_headers" | tr -d '\r' || true)"
if [ -z "$cookie" ]; then
  fail "login không đặt cookie sp_refresh"
else
  # Chỉ in các thuộc tính, không in giá trị cookie.
  attributes="$(printf '%s' "$cookie" | cut -d';' -f2- | tr -d ' ')"
  if printf '%s' "$attributes" | grep -qi 'SameSite=Lax' &&
    ! printf '%s' "$attributes" | grep -qiE '(^|;)Secure(;|$)' &&
    ! printf '%s' "$attributes" | grep -qi 'Partitioned'; then
    pass "cookie sp_refresh: $attributes"
  else
    fail "cookie sp_refresh có thuộc tính production trên http://localhost: $attributes"
  fi
fi

# Access token (JWT ký bằng JWT_SECRET) giữ trong biến, không in. Refresh token thì lưu dạng hash trong DB, không phụ
# thuộc JWT_SECRET, nên chỉ refresh thôi không chứng minh được secret còn nguyên sau khi tạo lại container.
access_token="$(jq -r '.accessToken // empty' "$WORK/login.json" 2>/dev/null || true)"
[ -n "$access_token" ] || fail "login không trả accessToken"

code="$(refresh_status)"
if [ "$code" = 200 ]; then pass "POST /auth/refresh → 200"; else fail "POST /auth/refresh → $code"; fi

# Secret chỉ nằm trong biến của script này, không in ra (chỉ in độ dài). Đọc và grep log TRƯỚC khi tạo lại
# container: `docker compose logs` chỉ giữ log của container hiện tại, nên sau `--force-recreate` log của container
# đầu (nơi sinh secret) đã mất.
secret="$(docker compose exec -T server cat /data/.jwt-secret 2>/dev/null || true)"
# grep_server_log <tên dòng>: FAIL nếu log server hiện tại chứa secret.
grep_server_log() {
  if docker compose logs --no-color server 2>&1 | grep -qF -- "$secret"; then
    fail "$1 chứa JWT secret"
  else
    pass "$1 không chứa JWT secret (${#secret} ký tự)"
  fi
}
if [ "${#secret}" -lt 32 ]; then
  fail "JWT secret không có trong volume (/data/.jwt-secret) hoặc ngắn hơn 32 ký tự"
  secret=""
else
  grep_server_log "log server (container đầu, lúc sinh secret)"
fi

# Tạo lại container server (không chỉ `restart`): `restart` giữ lớp ghi của container, nên secret lỡ ghi ra ngoài
# volume (ví dụ /tmp) vẫn còn và bước này sẽ xanh oan. Container mới chỉ còn những gì nằm trong volume.
if [ "${SKIP_RESTART:-0}" != "1" ]; then
  docker compose up -d --force-recreate --no-deps --wait server >/dev/null 2>&1
  # Access token cấp TRƯỚC khi tạo lại container: còn hợp lệ nghĩa là server dùng lại đúng JWT secret trong volume.
  code="$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $access_token" "$API/auth/me")"
  if [ "$code" = 200 ]; then
    pass "restart server → access token cũ vẫn hợp lệ (cùng JWT secret trong volume)"
  else
    fail "restart server → access token cũ $code (JWT secret đã đổi)"
  fi
  code="$(refresh_status)"
  if [ "$code" = 200 ]; then
    pass "restart server → refresh vẫn 200 (container tạo lại; DB giữ trong volume)"
  else
    fail "restart server → refresh $code (container tạo lại)"
  fi
  if [ -n "$secret" ]; then grep_server_log "log server (sau khi tạo lại)"; fi
fi
unset access_token secret

# Quyền file secret trong volume. Chỉ in mode, không in nội dung.
mode="$(docker compose exec -T server stat -c '%a' /data/.jwt-secret 2>/dev/null || true)"
mode="$(printf '%s' "$mode" | tr -d '\r\n')"
if [ "$mode" = 600 ]; then pass "file JWT secret quyền 600"; else fail "file JWT secret quyền '${mode}' (cần 600)"; fi

if [ "$failures" -ne 0 ]; then
  echo "Smoke: $failures kiểm tra đỏ." >&2
  exit 1
fi
echo "Smoke: mọi kiểm tra xanh."
