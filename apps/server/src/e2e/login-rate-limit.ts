import type { Env } from '../config/env.js';

/**
 * Giới hạn đăng nhập ở chế độ E2E (T20, D-122): mỗi test E2E đăng nhập qua UI, mọi request tới từ
 * cùng một IP, và refresh token xoay vòng nên các test không dùng chung phiên được. 5 lần/phút
 * (mặc định) chỉ vừa đủ 3 luồng chính; retry hay `--repeat-each` sẽ gặp 429.
 */
export const E2E_LOGIN_RATE_LIMIT = { limit: 1000, windowMs: 60_000 } as const;

/** `loginRateLimit` cho `createApp`: chỉ nới khi bật E2E; `undefined` = mặc định của app. */
export function loginRateLimitFor(env: Pick<Env, 'E2E'>) {
  return env.E2E === true ? E2E_LOGIN_RATE_LIMIT : undefined;
}
