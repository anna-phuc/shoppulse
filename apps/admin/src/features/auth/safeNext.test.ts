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
    // URL ngoài bị bỏ hẳn, không giữ lại path của nó.
    ['https://evil.com/admin/orders'],
    ['//evil.com/admin/inbox'],
    ['//evil.com/admin'],
    ['/\\evil.com'],
    ['/admin\\@evil.com'],
    ['/adminx'],
    ['/admin.evil.com'],
    ['/customer'],
    ['javascript:alert(1)'],
    ['/admin/login'],
    ['/admin/login?next=/admin'],
    // Kiểm tra trên đường dẫn đã chuẩn hoá: `..`, `%2e%2e`, `\\` không được thoát khỏi /admin.
    ['/admin/../../x'],
    ['/admin/..\\..\\x'],
    ['/admin/%2e%2e/customer'],
    ['/admin/orders/../login'],
    ['/admin/%2E%2E/admin/login'],
  ])('đích không an toàn hoặc vô nghĩa %s → /admin', (input) => {
    expect(safeNext(input)).toBe('/admin');
  });

  it('trả về đường dẫn đã chuẩn hoá', () => {
    expect(safeNext('/admin/./orders/../inbox?x=1')).toBe('/admin/inbox?x=1');
  });

  it('loginUrl mã hoá trang hiện tại vào next', () => {
    expect(loginUrl('/admin/orders?page=2')).toBe('/admin/login?next=%2Fadmin%2Forders%3Fpage%3D2');
  });
});
