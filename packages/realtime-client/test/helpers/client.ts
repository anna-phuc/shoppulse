import type { io } from 'socket.io-client';
import { vi } from 'vitest';

import { RealtimeClient, type RealtimeClientOptions } from '../../src';
import { startTestServer, type TestServer } from './test-server';

/** Reconnect nhanh, không jitter, để test không phải chờ 1–30 giây như mặc định. */
export const TEST_RECONNECTION = { delayMs: 20, maxDelayMs: 100, randomization: 0 } as const;

/**
 * Khoảng lặng để chứng minh client KHÔNG tự kết nối lại: 5 × `maxDelayMs`, đủ cho vài lần
 * reconnect nếu có lỗi. Chỉ dùng trong kịch bản "không được xảy ra" (CLAUDE.md cho phép thời
 * gian cố định khi đó là một phần của kịch bản).
 */
export const QUIET_WINDOW_MS = 5 * TEST_RECONNECTION.maxDelayMs;

export type TestClient = {
  client: RealtimeClient;
  getToken: ReturnType<typeof vi.fn<() => string | null>>;
  refreshToken: ReturnType<typeof vi.fn<RealtimeClientOptions['refreshToken']>>;
  onAuthFailed: ReturnType<typeof vi.fn<() => void>>;
  /** Đổi token mà `getToken()` trả về từ giờ. */
  setToken: (token: string | null) => void;
};

const cleanups: Array<() => Promise<void> | void> = [];

/** Đăng ký việc dọn sau mỗi test (chạy theo thứ tự ngược). */
export function onCleanup(fn: () => Promise<void> | void): void {
  cleanups.push(fn);
}

/**
 * Gọi trong `afterEach`: ngắt client, đóng server, trả lại timer thật, gỡ `window`/`document`
 * giả (installFakeBrowser) và biến môi trường đã stub (`vi.stubEnv`).
 */
export async function cleanup(): Promise<void> {
  vi.useRealTimers();
  for (const fn of cleanups.splice(0).reverse()) {
    try {
      await fn();
    } catch {
      // Dọn tiếp các mục còn lại; lỗi thật đã làm test đỏ trước đó.
    }
  }
  // Gỡ SAU khi client đã disconnect(): client có thể gỡ listener khỏi `window` lúc dừng.
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
}

/**
 * Tạo client tới `server` với token ban đầu `initialToken`. Mặc định `refreshToken` trả `false`.
 * `overrides` ghi đè options (truyền `reconnection: undefined` để dùng mặc định của client).
 */
export function createTestClient(
  server: TestServer,
  {
    initialToken = 'token-1',
    overrides = {},
    ioFactory,
  }: {
    initialToken?: string | null;
    overrides?: Partial<RealtimeClientOptions>;
    ioFactory?: typeof io;
  } = {},
): TestClient {
  let token = initialToken;
  const getToken = vi.fn<() => string | null>(() => token);
  const refreshToken = vi.fn<RealtimeClientOptions['refreshToken']>(() => Promise.resolve(false));
  const onAuthFailed = vi.fn<() => void>();
  const options: RealtimeClientOptions = {
    url: server.url,
    getToken,
    refreshToken,
    onAuthFailed,
    reconnection: { ...TEST_RECONNECTION },
    ...overrides,
  };
  const client =
    ioFactory === undefined ? new RealtimeClient(options) : new RealtimeClient(options, ioFactory);
  onCleanup(() => {
    client.disconnect();
  });
  return {
    client,
    getToken,
    refreshToken,
    onAuthFailed,
    setToken: (next) => {
      token = next;
    },
  };
}

/** Khởi động server test và tự đóng khi test xong. */
export async function startServer(
  ...args: Parameters<typeof startTestServer>
): Promise<TestServer> {
  const server = await startTestServer(...args);
  onCleanup(() => server.close());
  return server;
}
