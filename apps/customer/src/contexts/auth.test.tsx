import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { AccountScreen } from '@/components/account/AccountScreen';
import { LoginScreen } from '@/components/auth/LoginScreen';
import { DEMO_CUSTOMER } from '@/lib/auth/demoAccount';
import { AuthProbe, createAuthLog } from '@/test/authProbe';
import { fakeClients, onlyFakeClient } from '@/test/FakeRealtimeClient';
import {
  api,
  deferred,
  recordFetchCredentials,
  recordRequests,
  refreshOk,
  refreshRejected,
  server,
  sessionBody,
} from '@/test/msw';
import { currentUrl, setLocation } from '@/test/navigation';
import { renderApp } from '@/test/renderApp';
import { TestRoutes } from '@/test/routes';

const ADMIN_FORBIDDEN = 'Tài khoản này không có quyền truy cập cổng khách hàng';

/** Ghi lại mọi request `/auth/logout` (test 403 kiểm là không có). */
function recordLogout(requests: ReturnType<typeof recordRequests>) {
  return http.post(api('/auth/logout'), async ({ request }) => {
    await requests.record(request);
    return new HttpResponse(null, { status: 204 });
  });
}

describe('khôi phục phiên từ cookie (MSW)', () => {
  it('F5 khi đã đăng nhập: body refresh có audience customer + credentials, không nháy form login, vào app và kết nối socket', async () => {
    const requests = recordRequests();
    const credentials = recordFetchCredentials();
    const received = deferred();
    const respond = deferred();
    server.use(
      http.post(api('/auth/refresh'), async ({ request }) => {
        await requests.record(request);
        received.resolve();
        await respond.promise;
        return HttpResponse.json(sessionBody('tok-1'));
      }),
    );
    setLocation('/orders');
    const log = createAuthLog();
    renderApp(
      <>
        <AuthProbe log={log} />
        <TestRoutes />
      </>,
    );

    await act(() => received.promise);
    // Đang chờ server: chỉ màn chờ, không có form đăng nhập, chưa có nội dung.
    expect(screen.getByRole('status').textContent).toContain('Đang tải…');
    expect(screen.queryByLabelText('Mật khẩu')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Đơn hàng của tôi' })).toBeNull();

    respond.resolve();
    await log.until('authenticated:pending');
    expect(screen.getByRole('heading', { name: 'Đơn hàng của tôi' })).toBeTruthy();
    expect(currentUrl()).toBe('/orders');
    expect(requests.to('/auth/refresh')).toEqual([
      { path: '/auth/refresh', body: { audience: 'customer' }, authorization: null },
    ]);
    // Chỉ xét request auth: trang đích (từ T18) gọi thêm API, ngoài ý định của test này.
    expect(credentials.filter((c) => c.path.startsWith('/auth/'))).toEqual([
      { path: '/auth/refresh', credentials: 'include' },
    ]);
    expect(onlyFakeClient().connectCalls).toBe(1);
    // Không bao giờ qua trạng thái "chưa đăng nhập".
    expect(log.entries).toEqual(['unknown:pending', 'authenticated:pending']);
  });

  it('refresh 401 → về /login?next=<trang>, không gọi logout, không kết nối socket', async () => {
    const requests = recordRequests();
    server.use(refreshRejected(), recordLogout(requests));
    setLocation('/account?tab=x');
    const log = createAuthLog();
    renderApp(
      <>
        <AuthProbe log={log} />
        <TestRoutes />
      </>,
    );
    await log.until('anonymous:pending');
    expect(currentUrl()).toBe(`/login?next=${encodeURIComponent('/account?tab=x')}`);
    expect(requests.to('/auth/logout')).toHaveLength(0);
    expect(fakeClients.every((client) => client.connectCalls === 0)).toBe(true);
  });

  it('StrictMode: đúng 1 request /auth/refresh', async () => {
    const requests = recordRequests();
    server.use(refreshOk('tok-1', requests.record));
    setLocation('/orders');
    const log = createAuthLog();
    renderApp(
      <>
        <AuthProbe log={log} />
        <TestRoutes />
      </>,
      { strict: true },
    );
    await log.until('authenticated:pending');
    expect(requests.to('/auth/refresh')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Đơn hàng của tôi' })).toBeTruthy();
  });
});

describe('đăng nhập', () => {
  async function renderLogin(next = '/account') {
    server.use(refreshRejected());
    setLocation(`/login?next=${encodeURIComponent(next)}`);
    const log = createAuthLog();
    renderApp(
      <>
        <AuthProbe log={log} />
        <TestRoutes />
      </>,
    );
    await log.until('anonymous:pending');
    return log;
  }

  it('body login có audience customer; thành công → chuyển tới next', async () => {
    const requests = recordRequests();
    const log = await renderLogin('/account');
    const credentials = recordFetchCredentials();
    server.use(
      http.post(api('/auth/login'), async ({ request }) => {
        await requests.record(request);
        return HttpResponse.json(sessionBody('tok-login'));
      }),
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Email'), 'khach@shoppulse.dev');
    await user.type(screen.getByLabelText('Mật khẩu'), 'Khach@12345');
    await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    await log.until('authenticated:pending');
    expect(requests.to('/auth/login')).toEqual([
      {
        path: '/auth/login',
        body: { email: 'khach@shoppulse.dev', password: 'Khach@12345', audience: 'customer' },
        authorization: null,
      },
    ]);
    // Chỉ xét request auth: trang đích (từ T18) gọi thêm API, ngoài ý định của test này.
    expect(credentials.filter((c) => c.path.startsWith('/auth/'))).toEqual([
      { path: '/auth/login', credentials: 'include' },
    ]);
    expect(currentUrl()).toBe('/account');
  });

  it('tài khoản admin → 403: hiện message của server, gợi ý dùng Admin, KHÔNG gọi /auth/logout', async () => {
    const requests = recordRequests();
    const log = await renderLogin();
    const answered = deferred();
    server.use(
      recordLogout(requests),
      http.post(api('/auth/login'), async ({ request }) => {
        await requests.record(request);
        answered.resolve();
        return HttpResponse.json(
          { error: { code: 'FORBIDDEN', message: ADMIN_FORBIDDEN } },
          { status: 403 },
        );
      }),
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Email'), 'admin@shoppulse.dev');
    await user.type(screen.getByLabelText('Mật khẩu'), 'Admin@12345');
    await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    await act(() => answered.promise);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(ADMIN_FORBIDDEN);
    expect(alert.textContent).toContain('trang Admin');
    expect(requests.to('/auth/login')).toHaveLength(1);
    expect(requests.to('/auth/logout')).toHaveLength(0);
    expect(log.entries.at(-1)).toBe('anonymous:pending');
    expect(currentUrl()).toBe(`/login?next=${encodeURIComponent('/account')}`);
  });

  it('401 không có body đúng hợp đồng → câu dự phòng theo status', async () => {
    await renderLogin();
    server.use(http.post(api('/auth/login'), () => new HttpResponse('oops', { status: 401 })));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Email'), 'a@b.vn');
    await user.type(screen.getByLabelText('Mật khẩu'), 'x');
    await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Email hoặc mật khẩu không đúng.',
    );
  });

  it('"Dùng tài khoản demo" đăng nhập luôn bằng khách demo; bấm liên tiếp chỉ 1 request', async () => {
    const requests = recordRequests();
    const log = await renderLogin('/orders');
    const respond = deferred();
    const received = deferred();
    server.use(
      http.post(api('/auth/login'), async ({ request }) => {
        await requests.record(request);
        received.resolve();
        await respond.promise;
        return HttpResponse.json(sessionBody('tok-demo'));
      }),
    );
    const demo = screen.getByRole('button', { name: 'Dùng tài khoản demo' });
    // Hai cú bấm trong cùng một lượt sự kiện, trước khi React kịp render nút `disabled`.
    act(() => {
      demo.click();
      demo.click();
    });
    await act(() => received.promise);
    respond.resolve();
    await log.until('authenticated:pending');

    expect(requests.to('/auth/login')).toHaveLength(1);
    expect(requests.to('/auth/login')[0]?.body).toEqual({ ...DEMO_CUSTOMER, audience: 'customer' });
    expect(currentUrl()).toBe('/orders');
  });

  it('đang chờ khôi phục phiên: trang login chỉ hiện màn chờ, không chớp form', async () => {
    const received = deferred();
    server.use(
      http.post(api('/auth/refresh'), async () => {
        received.resolve();
        return new Promise<never>(() => undefined);
      }),
    );
    setLocation('/login');
    renderApp(<LoginScreen />);
    await act(() => received.promise);
    expect(screen.getByRole('status').textContent).toContain('Đang tải…');
    expect(screen.queryByLabelText('Mật khẩu')).toBeNull();
  });
});

describe('đăng xuất', () => {
  it('body logout có audience customer; về /login, socket ngắt kết nối', async () => {
    const requests = recordRequests();
    server.use(
      refreshOk('tok-1'),
      http.post(api('/auth/logout'), async ({ request }) => {
        await requests.record(request);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    setLocation('/account');
    const log = createAuthLog();
    renderApp(
      <>
        <AuthProbe log={log} />
        <TestRoutes>
          <AccountScreen />
        </TestRoutes>
      </>,
    );
    await log.until('authenticated:pending');
    const client = onlyFakeClient();
    expect(client.connectCalls).toBe(1);
    const credentials = recordFetchCredentials();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Đăng xuất' }));
    await log.until('anonymous:pending');

    expect(requests.to('/auth/logout')).toEqual([
      {
        path: '/auth/logout',
        body: { audience: 'customer' },
        authorization: null,
      },
    ]);
    expect(credentials).toEqual([{ path: '/auth/logout', credentials: 'include' }]);
    expect(currentUrl()).toBe('/login');
    expect(client.disconnectCalls).toBe(1);
  });
});
