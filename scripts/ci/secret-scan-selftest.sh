#!/usr/bin/env bash
# Self-test của bước quét secret (D-131): chứng minh scan thật sự bắt được secret, không chỉ "xanh".
# Mỗi mutant là một repo git tạm trong thư mục tạm của máy chạy; secret giả được SINH LÚC CHẠY (openssl),
# không nằm trong repo, không được push. Riêng S6 quét chính repo này với cấu hình đã bỏ allowlist.
#
#   S1  token dạng GitHub PAT, commit rồi xoá ở commit sau   -> gitleaks đỏ (github-pat), kể cả khi đã xoá
#   S2  khoá RSA PEM (file .txt, bắt theo nội dung)          -> gitleaks đỏ (private-key)
#   S3  JWT_SECRET=<base64 48 byte> trong .env.example        -> gitleaks đỏ (shoppulse-jwt-secret-literal)
#   S4  apps/server/.env bị track                             -> check-tracked-files đỏ
#   S5  file SQLite .db bị track                              -> check-tracked-files đỏ
#   S6  repo này, cấu hình bỏ khối allowlist                  -> gitleaks đỏ ở fixture test (allowlist cần thiết)
#   S8a `process.env.JWT_SECRET ?? "<base64>"`                -> gitleaks đỏ (shoppulse-jwt-secret-literal)
#   S8b `process.env.JWT_SECRET || '<base64>'`                -> gitleaks đỏ (cùng luật)
#   S8c compose `JWT_SECRET: ${JWT_SECRET:-<base64>}`          -> gitleaks đỏ (cùng luật)
#   S9  fixture thật trong apps/server/test/setup.ts + secret
#       trong apps/server/test/leak.ts                        -> đúng 1 phát hiện, ở leak.ts (allowlist theo giá trị,
#                                                                không theo thư mục)
#   S10 mọi lệnh `gitleaks git` trong workflow có --redact   -> kiểm tĩnh
#   K   repo đối chứng không có secret                        -> gitleaks xanh (cấu hình không báo bừa)
#   K2  repo chỉ có fixture trong apps/server/test/setup.ts   -> gitleaks xanh (allowlist có tác dụng)
# S7 (repo này với cấu hình thật -> xanh) là bước scan chính trong workflow.
#
# Dùng: scripts/ci/secret-scan-selftest.sh <đường dẫn binary gitleaks>
#       SKIP_GITLEAKS=1 scripts/ci/secret-scan-selftest.sh   (chỉ S4, S5; dùng ở máy không có gitleaks)
# Không in giá trị secret: gitleaks chạy với --redact, output chỉ đọc RuleID từ report JSON.
set -euo pipefail

GITLEAKS="${1:-}"
ROOT="$(git rev-parse --show-toplevel)"
CHECK_FILES="$ROOT/scripts/ci/check-tracked-files.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

if [ "${SKIP_GITLEAKS:-0}" != "1" ]; then
  [ -x "$GITLEAKS" ] || { echo "Cần đường dẫn tới binary gitleaks (tham số 1)." >&2; exit 2; }
  command -v jq >/dev/null || { echo "Cần jq để đọc report của gitleaks." >&2; exit 2; }
fi

failures=0
pass() { printf '  %-3s OK    %s\n' "$1" "$2"; }
fail() { printf '  %-3s FAIL  %s\n' "$1" "$2"; failures=$((failures + 1)); }

# Repo tạm có một commit vô hại; in đường dẫn ra stdout.
new_repo() {
  local dir="$WORK/$1"
  git init -q "$dir"
  git -C "$dir" config user.email selftest@example.invalid
  git -C "$dir" config user.name selftest
  git -C "$dir" config commit.gpgsign false
  printf 'export const API_URL = "http://localhost:4000";\n' >"$dir/config.ts"
  git -C "$dir" add -A
  git -C "$dir" commit -qm baseline
  printf '%s\n' "$dir"
}

commit_all() {
  git -C "$1" add -A -f
  git -C "$1" commit -qm "$2"
}

# Chạy gitleaks trên lịch sử git của <dir>. Exit 3 = có phát hiện (tách khỏi exit 1 = lỗi chạy/cấu hình).
scan() {
  local dir="$1" config="$2" report="$3"
  set +e
  "$GITLEAKS" git --no-banner --redact --exit-code 3 --config "$config" \
    --report-format json --report-path "$report" "$dir" >"$report.log" 2>&1
  local code=$?
  set -e
  return "$code"
}

expect_leak() {
  local id="$1" dir="$2" rule="$3" config="${4:-$ROOT/.gitleaks.toml}" code=0
  local report="$WORK/$id.json"
  scan "$dir" "$config" "$report" || code=$?
  if [ "$code" -ne 3 ]; then
    fail "$id" "gitleaks exit $code, cần 3 (có phát hiện). Log (đã redact):"
    sed 's/^/        /' "$report.log"
    return
  fi
  local rules
  rules="$(jq -r '[.[].RuleID] | unique | join(",")' "$report")"
  if jq -e --arg r "$rule" 'any(.[]; .RuleID == $r)' "$report" >/dev/null; then
    pass "$id" "đỏ như kỳ vọng, luật: $rules"
  else
    fail "$id" "đỏ nhưng không có luật $rule (có: $rules)"
  fi
}

expect_clean() {
  local id="$1" dir="$2" code=0
  scan "$dir" "$ROOT/.gitleaks.toml" "$WORK/$id.json" || code=$?
  if [ "$code" -eq 0 ]; then
    pass "$id" "xanh như kỳ vọng"
  else
    fail "$id" "gitleaks exit $code, cần 0. Log (đã redact):"
    sed 's/^/        /' "$WORK/$id.json.log"
  fi
}

# Đúng một phát hiện, của luật <rule>, ở file <file> (đường dẫn trong repo).
expect_single_leak() {
  local id="$1" dir="$2" rule="$3" file="$4" code=0
  local report="$WORK/$id.json"
  scan "$dir" "$ROOT/.gitleaks.toml" "$report" || code=$?
  if [ "$code" -ne 3 ]; then
    fail "$id" "gitleaks exit $code, cần 3 (có phát hiện). Log (đã redact):"
    sed 's/^/        /' "$report.log"
    return
  fi
  local found
  found="$(jq -r '[.[] | "\(.RuleID)@\(.File)"] | join(",")' "$report")"
  if [ "$found" = "$rule@$file" ]; then
    pass "$id" "đỏ như kỳ vọng, đúng 1 phát hiện: $found"
  else
    fail "$id" "cần đúng 1 phát hiện $rule@$file, có: $found"
  fi
}

expect_files_red() {
  local id="$1" dir="$2"
  if "$CHECK_FILES" "$dir" >/dev/null 2>&1; then
    fail "$id" "check-tracked-files vẫn xanh"
  else
    pass "$id" "check-tracked-files đỏ như kỳ vọng"
  fi
}

echo "Self-test quét secret (D-131):"

if [ "${SKIP_GITLEAKS:-0}" != "1" ]; then
  "$GITLEAKS" version | sed 's/^/  gitleaks /'

  dir="$(new_repo K)"
  expect_clean K "$dir"

  dir="$(new_repo S1)"
  # Ghép tiền tố để chính file này không khớp luật github-pat.
  printf 'const token = "%s%s";\n' "gh""p_" "$(openssl rand -hex 18)" >"$dir/token.ts"
  commit_all "$dir" "add token"
  git -C "$dir" rm -q token.ts
  git -C "$dir" commit -qm "remove token"
  expect_leak S1 "$dir" github-pat

  dir="$(new_repo S2)"
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$dir/notes.txt" 2>/dev/null
  commit_all "$dir" "add key"
  expect_leak S2 "$dir" private-key

  # Dòng fixture lấy từ chính file test của server (không chép giá trị vào đây), dùng cho S9 và K2.
  fixture_line="$(grep -F "TEST_JWT_SECRET = '" "$ROOT/apps/server/test/setup.ts" || true)"
  [ -n "$fixture_line" ] || { echo "Không tìm thấy dòng TEST_JWT_SECRET trong apps/server/test/setup.ts." >&2; exit 2; }

  dir="$(new_repo K2)"
  mkdir -p "$dir/apps/server/test"
  printf '%s\n' "$fixture_line" >"$dir/apps/server/test/setup.ts"
  commit_all "$dir" "add fixture"
  expect_clean K2 "$dir"

  dir="$(new_repo S3)"
  printf 'NODE_ENV=production\nJWT_SECRET=%s\n' "$(openssl rand -base64 48)" >"$dir/.env.example"
  commit_all "$dir" "add env example"
  expect_leak S3 "$dir" shoppulse-jwt-secret-literal

  dir="$(new_repo S8a)"
  printf 'const s = process.env.JWT_SECRET ?? "%s";\n' "$(openssl rand -base64 48)" >"$dir/secret.ts"
  commit_all "$dir" "fallback ??"
  expect_leak S8a "$dir" shoppulse-jwt-secret-literal

  dir="$(new_repo S8b)"
  printf "const s = process.env.JWT_SECRET || '%s';\n" "$(openssl rand -base64 48)" >"$dir/secret.ts"
  commit_all "$dir" "fallback ||"
  expect_leak S8b "$dir" shoppulse-jwt-secret-literal

  dir="$(new_repo S8c)"
  # Ghép `$` và `{` lúc chạy để chính file này không chứa mẫu của S8c.
  printf 'services:\n  server:\n    environment:\n      JWT_SECRET: %s{JWT_SECRET:-%s}\n' '$' \
    "$(openssl rand -base64 48)" >"$dir/docker-compose.yml"
  commit_all "$dir" "compose default"
  expect_leak S8c "$dir" shoppulse-jwt-secret-literal

  dir="$(new_repo S9)"
  mkdir -p "$dir/apps/server/test"
  printf '%s\n' "$fixture_line" >"$dir/apps/server/test/setup.ts"
  printf 'const JWT_SECRET = "%s";\n' "$(openssl rand -base64 48)" >"$dir/apps/server/test/leak.ts"
  commit_all "$dir" "leak next to fixture"
  expect_single_leak S9 "$dir" shoppulse-jwt-secret-literal apps/server/test/leak.ts

  no_allowlist="$WORK/no-allowlist.toml"
  sed '/^# BEGIN allowlist/,/^# END allowlist/d' "$ROOT/.gitleaks.toml" >"$no_allowlist"
  if grep -q '^\[\[allowlists\]\]' "$no_allowlist"; then
    fail S6 "không bỏ được khối allowlist (thiếu dấu BEGIN/END?)"
  else
    expect_leak S6 "$ROOT" shoppulse-jwt-secret-literal "$no_allowlist"
  fi
fi

# S10: workflow không được chạy gitleaks git mà thiếu --redact (log CI sẽ in giá trị).
workflow="$ROOT/.github/workflows/secret-scan.yml"
scan_lines="$(grep -E 'gitleaks"? git ' "$workflow" || true)"
if [ -z "$scan_lines" ]; then
  fail S10 "không tìm thấy lệnh gitleaks git trong $workflow"
elif printf '%s\n' "$scan_lines" | grep -qv -- '--redact'; then
  fail S10 "có lệnh gitleaks git thiếu --redact"
else
  pass S10 "mọi lệnh gitleaks git trong workflow có --redact"
fi

dir="$(new_repo S4)"
mkdir -p "$dir/apps/server"
printf 'NODE_ENV=development\n' >"$dir/apps/server/.env"
commit_all "$dir" "track .env"
expect_files_red S4 "$dir"

dir="$(new_repo S5)"
: >"$dir/dev.db"
commit_all "$dir" "track db"
expect_files_red S5 "$dir"

if [ "$failures" -ne 0 ]; then
  echo "Self-test: $failures mutant không cho kết quả như kỳ vọng." >&2
  exit 1
fi
echo "Self-test: mọi mutant cho kết quả như kỳ vọng."
