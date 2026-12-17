import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { api, deferred, server } from '@/test/msw';
import { navigation, setLocation } from '@/test/navigation';
import { ADMIN, CUSTOMER, anonymous, authenticated, renderWithStore } from '@/test/render';

import { DEMO_ADMIN } from './demoAccount';
import { NOT_ADMIN_MESSAGE } from './loginError';
import { LoginScreen } from './LoginScreen';

const submitButton = () => screen.getByRole('button', { name: /Đăng nhập/ });

async function fillAndSubmit(email = 'admin@shoppulse.dev', password = 'Admin@12345') {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Mật khẩu'), password);
  await user.click(submitButton());
  return user;
}

const errorBody = (code: string, message: string) => ({ error: { code, message } });

describe('LoginScreen', () => {
  it('(1) đăng nhập đúng → authenticated, token chỉ trong store, chuyển tới next', async () => {
    let body: unknown = null;
    server.use(
      http.post(api('/auth/login'), async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ accessToken: 'tok-admin', user: ADMIN });
      }),
    );
    setLocation('/admin/login', 'next=%2Fadmin%2Forders%3Fpage%3D2');
    const { store } = renderWithStore(<LoginScreen />, { auth: anonymous });

    await fillAndSubmit();

    await waitFor(() => {
      expect(navigation.router.replace).toHaveBeenCalledWith('/admin/orders?page=2');
    });
    // T23 (9): Admin luôn gửi audience admin.
    expect(body).toEqual({
      email: 'admin@shoppulse.dev',
      password: 'Admin@12345',
      audience: 'admin',
    });
    expect(store.getState().auth).toEqual(authenticated('tok-admin'));
    expect(window.localStorage.length).toBe(0);
    expect(document.cookie).not.toContain('tok-admin');
  });

  it('không có next (hoặc next không an toàn) → chuyển về /admin', async () => {
    server.use(
      http.post(api('/auth/login'), () => HttpResponse.json({ accessToken: 'tok', user: ADMIN })),
    );
    setLocation('/admin/login', 'next=https%3A%2F%2Fevil.com');
    renderWithStore(<LoginScreen />, { auth: anonymous });

    await fillAndSubmit();

    await waitFor(() => {
      expect(navigation.router.replace).toHaveBeenCalledWith('/admin');
    });
  });

  it('(2) sai mật khẩu → nút bị disable khi đang gửi, rồi hiện message 401 của server', async () => {
    const received = deferred();
    const release = deferred();
    server.use(
      http.post(api('/auth/login'), async () => {
        received.resolve();
        await release.promise; // giữ response để kiểm tra trạng thái đang gửi
        return HttpResponse.json(errorBody('UNAUTHORIZED', 'Email hoặc mật khẩu không đúng'), {
          status: 401,
        });
      }),
    );
    const { store } = renderWithStore(<LoginScreen />, { auth: anonymous });

    await fillAndSubmit('admin@shoppulse.dev', 'sai-mat-khau');
    await received.promise; // server đã nhận request

    await waitFor(() => {
      expect(submitButton()).toHaveProperty('disabled', true);
    });
    release.resolve();

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Email hoặc mật khẩu không đúng',
    );
    expect(submitButton()).toHaveProperty('disabled', false);
    expect(store.getState().auth.status).toBe('anonymous');
    expect(navigation.router.replace).not.toHaveBeenCalled();
  });

  it('429 → hiện message rate limit của server', async () => {
    server.use(
      http.post(api('/auth/login'), () =>
        HttpResponse.json(
          errorBody('RATE_LIMITED', 'Đăng nhập quá nhiều lần, vui lòng thử lại sau'),
          { status: 429 },
        ),
      ),
    );
    renderWithStore(<LoginScreen />, { auth: anonymous });

    await fillAndSubmit();

    expect((await screen.findByRole('alert')).textContent).toContain('Đăng nhập quá nhiều lần');
  });

  it('server trả body lạ / lỗi mạng → câu dự phòng tiếng Việt', async () => {
    server.use(
      http.post(api('/auth/login'), () => HttpResponse.text('<html>502</html>', { status: 502 })),
    );
    renderWithStore(<LoginScreen />, { auth: anonymous });
    const user = await fillAndSubmit();
    expect((await screen.findByRole('alert')).textContent).toContain('Đăng nhập không thành công');

    server.use(http.post(api('/auth/login'), () => HttpResponse.error()));
    await user.click(submitButton());
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Không kết nối được máy chủ');
    });
  });

  it('(10) tài khoản khách → server 403: hiện message của server, KHÔNG gọi /auth/logout, không chuyển trang', async () => {
    const serverMessage = 'Tài khoản này không có quyền truy cập trang quản trị';
    let logoutCalls = 0;
    server.use(
      http.post(api('/auth/login'), () =>
        HttpResponse.json(errorBody('FORBIDDEN', serverMessage), { status: 403 }),
      ),
      http.post(api('/auth/logout'), () => {
        logoutCalls++;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { store } = renderWithStore(<LoginScreen />, { auth: anonymous });

    await fillAndSubmit('khach@shoppulse.dev', 'Khach@12345');

    expect((await screen.findByRole('alert')).textContent).toBe(serverMessage);
    expect(logoutCalls).toBe(0);
    expect(store.getState().auth).toEqual(anonymous);
    expect(navigation.router.replace).not.toHaveBeenCalled();
    // Thử lại được ngay: form không bị khoá.
    expect(submitButton()).toHaveProperty('disabled', false);
  });

  it('phòng thủ: server trả 200 với tài khoản khách → không mở phiên, báo không có quyền, không gọi /auth/logout', async () => {
    let logoutCalls = 0;
    server.use(
      http.post(api('/auth/login'), () =>
        HttpResponse.json({ accessToken: 'tok-khach', user: CUSTOMER }),
      ),
      http.post(api('/auth/logout'), () => {
        logoutCalls++;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { store } = renderWithStore(<LoginScreen />, { auth: anonymous });

    await fillAndSubmit('khach@shoppulse.dev', 'Khach@12345');

    expect((await screen.findByRole('alert')).textContent).toContain(NOT_ADMIN_MESSAGE);
    expect(logoutCalls).toBe(0);
    expect(store.getState().auth).toEqual(anonymous);
    expect(navigation.router.replace).not.toHaveBeenCalled();
  });

  it('bỏ trống / email sai định dạng → báo lỗi tại ô, không gửi request', async () => {
    renderWithStore(<LoginScreen />, { auth: anonymous });
    const user = userEvent.setup();

    await user.click(submitButton());
    expect(await screen.findByText('Vui lòng nhập email')).toBeTruthy();
    expect(screen.getByText('Vui lòng nhập mật khẩu')).toBeTruthy();

    await user.type(screen.getByLabelText('Email'), 'khong-phai-email');
    expect(await screen.findByText('Email không đúng định dạng')).toBeTruthy();
    // onUnhandledRequest: 'error' – nếu form gửi request, test đã lỗi.
  });

  it('nút "Dùng tài khoản demo" điền sẵn admin demo', async () => {
    renderWithStore(<LoginScreen />, { auth: anonymous });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Dùng tài khoản demo' }));

    expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe(DEMO_ADMIN.email);
    expect(screen.getByLabelText<HTMLInputElement>('Mật khẩu').value).toBe(DEMO_ADMIN.password);
  });

  it('chưa biết phiên → màn chờ, không hiện form (không chớp trang login khi F5)', () => {
    renderWithStore(<LoginScreen />);
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();
  });

  it('đã đăng nhập mà vào trang login → chuyển ngay tới next', async () => {
    setLocation('/admin/login', 'next=%2Fadmin%2Finbox');
    renderWithStore(<LoginScreen />, { auth: authenticated() });
    await waitFor(() => {
      expect(navigation.router.replace).toHaveBeenCalledWith('/admin/inbox');
    });
    expect(screen.queryByLabelText('Email')).toBeNull();
  });
});
