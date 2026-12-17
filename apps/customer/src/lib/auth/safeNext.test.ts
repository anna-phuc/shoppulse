import { describe, expect, it } from 'vitest';

import { loginUrl, safeNext } from './safeNext';

describe('safeNext: chỉ đường dẫn nội bộ', () => {
  it.each([
    ['/account', '/account'],
    ['/orders/abc?x=1#y', '/orders/abc?x=1#y'],
    [null, '/orders'],
    ['', '/orders'],
    ['/', '/orders'],
    ['/login', '/orders'],
    ['/login?next=/x', '/orders'],
    ['//evil.com', '/orders'],
    ['https://evil.com/account', '/orders'],
    ['javascript:alert(1)', '/orders'],
    ['/\\evil.com', '/orders'],
    ['/orders/../login', '/orders'],
  ])('%s → %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it('loginUrl mã hoá đích quay lại', () => {
    expect(loginUrl('/account?tab=a')).toBe('/login?next=%2Faccount%3Ftab%3Da');
  });
});
