import { describe, expect, it } from 'vitest';

import { createRateLimiter } from '../../src/realtime/rate-limit.js';

describe('rate limiter (cửa sổ trượt)', () => {
  it('10 lần trong 10 giây được phép, lần thứ 11 bị chặn; sau khi cửa sổ trượt qua thì được lại', () => {
    let now = 0;
    const limiter = createRateLimiter({ max: 10, windowMs: 10_000 }, () => new Date(now));

    const results = Array.from({ length: 11 }, () => {
      now += 500;
      return limiter.tryConsume('sock');
    });
    expect(results).toEqual([...Array<boolean>(10).fill(true), false]);

    now = 500 + 10_000; // lần đầu (t=500) vừa ra khỏi cửa sổ
    expect(limiter.tryConsume('sock')).toBe(true);
    expect(limiter.tryConsume('sock')).toBe(false);
  });

  it('mỗi khoá đếm riêng; forget xoá bộ đếm', () => {
    const limiter = createRateLimiter({ max: 1, windowMs: 1000 }, () => new Date(0));

    expect(limiter.tryConsume('a')).toBe(true);
    expect(limiter.tryConsume('b')).toBe(true);
    expect(limiter.tryConsume('a')).toBe(false);
    limiter.forget('a');
    expect(limiter.size).toBe(1);
    expect(limiter.tryConsume('a')).toBe(true);
  });
});
