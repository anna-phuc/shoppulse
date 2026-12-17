import { describe, expect, it } from 'vitest';

import { loginErrorMessage } from './loginError';

describe('loginErrorMessage', () => {
  it('ưu tiên message của server khi body đúng hợp đồng', () => {
    expect(
      loginErrorMessage({
        status: 401,
        data: { error: { code: 'UNAUTHORIZED', message: 'Sai rồi' } },
      }),
    ).toBe('Sai rồi');
  });

  it.each([
    [{ status: 401, data: null }, 'Email hoặc mật khẩu không đúng.'],
    [{ status: 403, data: null }, 'Tài khoản này không có quyền truy cập trang quản trị.'],
    [{ status: 429, data: 'Too many' }, 'Đăng nhập quá nhiều lần, vui lòng thử lại sau.'],
    [{ status: 500, data: {} }, 'Đăng nhập không thành công. Vui lòng thử lại.'],
    [
      { status: 'PARSING_ERROR', originalStatus: 502, data: '<html>', error: 'x' },
      'Đăng nhập không thành công. Vui lòng thử lại.',
    ],
    [
      { status: 'FETCH_ERROR', error: 'TypeError' },
      'Không kết nối được máy chủ. Vui lòng thử lại.',
    ],
    [
      { status: 'TIMEOUT_ERROR', error: 'timeout' },
      'Không kết nối được máy chủ. Vui lòng thử lại.',
    ],
    [new Error('lạ'), 'Không kết nối được máy chủ. Vui lòng thử lại.'],
  ])('%j → câu dự phòng phù hợp', (error, expected) => {
    expect(loginErrorMessage(error)).toBe(expected);
  });
});
