import { describe, expect, it } from 'vitest';

import { loginUrl, safeNext } from './safeNext';

describe('safeNext', () => {
  it.each([
    ['/admin', '/admin'],
    ['/admin/orders', '/admin/orders'],
    ['/admin/orders?page=3&status=pending', '/admin/orders?page=3&status=pending'],
    ['/admin/inbox#c_1', '/admin/inbox#c_1'],
  ])('giữ đường dẫn nội bộ %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it.each([
    [null],
    [''],
    ['https://evil.com/admin'],
    ['//evil.com/admin'],
    ['/\\evil.com'],
    ['/admin\\@evil.com'],
    ['/adminx'],
    ['/admin.evil.com'],
    ['/customer'],
    ['javascript:alert(1)'],
    ['/admin/login'],
    ['/admin/login?next=/admin'],
  ])('đích không an toàn hoặc vô nghĩa %s → /admin', (input) => {
    expect(safeNext(input)).toBe('/admin');
  });

  it('loginUrl mã hoá trang hiện tại vào next', () => {
    expect(loginUrl('/admin/orders?page=2')).toBe('/admin/login?next=%2Fadmin%2Forders%3Fpage%3D2');
  });
});
