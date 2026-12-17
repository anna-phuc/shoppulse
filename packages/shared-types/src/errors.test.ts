import { describe, expect, it } from 'vitest';

import { ERROR_CODES } from './errors';

describe('ERROR_CODES', () => {
  it('đủ các mã, gồm UNAVAILABLE cho lỗi đường truyền phía client (D-050)', () => {
    expect(ERROR_CODES).toEqual([
      'UNAUTHORIZED',
      'FORBIDDEN',
      'NOT_FOUND',
      'VALIDATION',
      'CONFLICT',
      'INVALID_TRANSITION',
      'RATE_LIMITED',
      'INTERNAL',
      'UNAVAILABLE',
    ]);
  });
});
