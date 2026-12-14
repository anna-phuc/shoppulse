import { systemClock, type Clock } from '../lib/clock.js';

export type RateLimitConfig = { max: number; windowMs: number };

/**
 * Cửa sổ trượt theo khoá (mỗi socket một khoá): tối đa `max` lần trong `windowMs` gần nhất.
 * Clock inject được để test tua thời gian thay vì chờ thật.
 */
export function createRateLimiter({ max, windowMs }: RateLimitConfig, clock: Clock = systemClock) {
  const hits = new Map<string, number[]>();

  return {
    /** Ghi một lần dùng nếu còn hạn mức; trả `false` khi đã đủ `max` lần trong cửa sổ. */
    tryConsume(key: string): boolean {
      const now = clock().getTime();
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      return true;
    },

    /** Gọi khi socket ngắt để không giữ bộ đếm của socket đã đi. */
    forget(key: string): void {
      hits.delete(key);
    },

    get size(): number {
      return hits.size;
    },
  };
}

export type RateLimiter = ReturnType<typeof createRateLimiter>;
