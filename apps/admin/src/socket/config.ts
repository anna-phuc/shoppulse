/**
 * Cấu hình realtime đọc từ env **lúc gọi**, không ở cấp module (test đổi được bằng `vi.stubEnv`).
 * Viết nguyên văn `process.env.NEXT_PUBLIC_*` để Next thay giá trị lúc build.
 */
export function realtimeUrl(): string {
  return process.env.NEXT_PUBLIC_WS_URL ?? 'http://localhost:4000';
}

/**
 * Cờ demo tools (nút "Giả lập mất mạng", switch batch – T16). Bản production của portfolio bật cờ
 * này (T22A); tắt thì `simulateOffline()` của client trả `false` khi `NODE_ENV === 'production'`.
 */
export function demoToolsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_TOOLS === 'true';
}
