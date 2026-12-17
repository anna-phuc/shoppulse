import { describe, expect, it } from 'vitest';

import { apiErrorBodySchema, loginResponseSchema } from './responses';

const admin = { id: 'u_1', email: 'admin@shoppulse.dev', role: 'admin', customerId: null };

describe('apiErrorBodySchema', () => {
  it('nhận body lỗi của server, có hoặc không có details', () => {
    const plain = { error: { code: 'UNAUTHORIZED', message: 'Sai email hoặc mật khẩu' } };
    expect(apiErrorBodySchema.parse(plain)).toEqual(plain);
    const withDetails = {
      error: { code: 'VALIDATION', message: 'Dữ liệu không hợp lệ', details: [{ path: 'email' }] },
    };
    expect(apiErrorBodySchema.parse(withDetails)).toEqual(withDetails);
  });

  it('nhận mã UNAVAILABLE (D-050)', () => {
    const body = { error: { code: 'UNAVAILABLE', message: 'NOT_CONNECTED' } };
    expect(apiErrorBodySchema.parse(body)).toEqual(body);
  });

  it.each([
    ['code lạ', { error: { code: 'TEAPOT', message: 'x' } }],
    ['thiếu message', { error: { code: 'INTERNAL' } }],
    ['không bọc trong error', { code: 'INTERNAL', message: 'x' }],
    ['HTML từ proxy', '<html>502</html>'],
  ])('từ chối %s', (_label, body) => {
    expect(apiErrorBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('loginResponseSchema', () => {
  it('nhận response login của admin và của khách', () => {
    expect(loginResponseSchema.parse({ accessToken: 'tok', user: admin })).toEqual({
      accessToken: 'tok',
      user: admin,
    });
    const customer = {
      id: 'u_2',
      email: 'khach@shoppulse.dev',
      role: 'customer',
      customerId: 'c_1',
    };
    expect(loginResponseSchema.parse({ accessToken: 'tok', user: customer }).user).toEqual(
      customer,
    );
  });

  it('bỏ field lạ thay vì báo lỗi (server thêm field mới không làm hỏng client cũ)', () => {
    expect(loginResponseSchema.parse({ accessToken: 'tok', user: admin, expiresIn: 900 })).toEqual({
      accessToken: 'tok',
      user: admin,
    });
  });

  it.each([
    ['token rỗng', { accessToken: '', user: admin }],
    ['thiếu user', { accessToken: 'tok' }],
    ['role lạ', { accessToken: 'tok', user: { ...admin, role: 'owner' } }],
    ['admin có customerId', { accessToken: 'tok', user: { ...admin, customerId: 'c_1' } }],
  ])('từ chối %s', (_label, body) => {
    expect(loginResponseSchema.safeParse(body).success).toBe(false);
  });
});
