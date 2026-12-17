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

/**
 * Công cụ demo dùng được không: cờ `NEXT_PUBLIC_DEMO_TOOLS` **hoặc** không phải production. Cùng
 * điều kiện mà realtime-client dùng để bật `simulateOffline()` (D-052), nên UI không hiện một nút
 * mà client sẽ từ chối. Dùng cho card "Công cụ demo" và "Hiệu năng" của Settings (D-058).
 */
export function demoToolsAvailable(): boolean {
  return demoToolsEnabled() || process.env.NODE_ENV !== 'production';
}
