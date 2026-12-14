import { describe, expect, it } from 'vitest';

import { LIMITS, ROOMS } from './constants';

describe('ROOMS', () => {
  it('tạo đúng tên room', () => {
    expect(ROOMS.admins).toBe('admins');
    expect(ROOMS.customers).toBe('customers');
    expect(ROOMS.customer('cus_1')).toBe('customer:cus_1');
    expect(ROOMS.conversation('conv_1')).toBe('conversation:conv_1');
  });
});

describe('LIMITS', () => {
  it('khớp giá trị trong task T02', () => {
    expect(LIMITS).toEqual({
      CHAT_MAX_LENGTH: 1000,
      BATCH_WINDOW_MS: 250,
      TYPING_TIMEOUT_MS: 3000,
      SEQ_BUFFER_SIZE: 1000,
      CHAT_RATE_LIMIT: { max: 10, windowMs: 10_000 },
      ACK_TIMEOUT_MS: 5000,
      ACCESS_TOKEN_TTL_SEC: 900,
      REFRESH_TOKEN_TTL_SEC: 604_800,
    });
  });
});
