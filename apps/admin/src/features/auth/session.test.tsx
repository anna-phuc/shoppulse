import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { StrictMode } from 'react';
import { describe, expect, it } from 'vitest';

import { makeStore } from '@/store';
import { StoreProvider } from '@/store/StoreProvider';
import { useAppStore } from '@/store/hooks';
import { api as apiUrl, deferred, server } from '@/test/msw';
import { navigation, setLocation } from '@/test/navigation';
import { ADMIN, CUSTOMER, authenticated } from '@/test/render';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { AuthGate } from './AuthGate';
import { LoginScreen } from './LoginScreen';
import { SessionBootstrap } from './SessionBootstrap';
import { logout } from './session';

/** Giống app thật: StrictMode (effect chạy 2 lần ở dev) + StoreProvider + SessionBootstrap. */
function renderApp(children: React.ReactNode) {
  let storeRef: ReturnType<typeof useAppStore> | null = null;
  function CaptureStore() {
    storeRef = useAppStore();
    return null;
  }
  render(
    <StrictMode>
      <StoreProvider initialTheme="light">
        <CaptureStore />
        <SessionBootstrap />
        <ThemeProvider>{children}</ThemeProvider>
      </StoreProvider>
    </StrictMode>,
  );
  return () => {
    if (!storeRef) throw new Error('store chưa sẵn sàng');
    return storeRef;
  };
}

describe('khôi phục phiên khi khởi động', () => {
  it('F5 khi đã đăng nhập: StrictMode chỉ 1 lần /auth/refresh, không chớp trang login, hiện nội dung', async () => {
    let refreshCalls = 0;
    const release = deferred();
    server.use(
      http.post(apiUrl('/auth/refresh'), async () => {
        refreshCalls++;
        await release.promise;
        return HttpResponse.json({ accessToken: 'tok', user: ADMIN });
      }),
    );
    setLocation('/admin');
    const store = renderApp(
      <AuthGate>
        <p>Trang tổng quan</p>
      </AuthGate>,
    );

    // Trong lúc chờ refresh: màn chờ, không có form đăng nhập, không chuyển trang.
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();
    release.resolve();

    expect(await screen.findByText('Trang tổng quan')).toBeTruthy();
    // Refresh token xoay vòng: hai lần refresh song song sẽ bị coi là dùng lại token (D-104).
    expect(refreshCalls).toBe(1);
    expect(navigation.router.replace).not.toHaveBeenCalled();
    expect(store().getState().auth).toEqual(authenticated('tok'));
  });

  it('không có cookie (refresh 401) → anonymous, AuthGate chuyển về login', async () => {
    server.use(
      http.post(apiUrl('/auth/refresh'), () =>
        HttpResponse.json(
          { error: { code: 'UNAUTHORIZED', message: 'Thiếu token' } },
          { status: 401 },
        ),
      ),
    );
    setLocation('/admin/orders');
    renderApp(
      <AuthGate>
        <p>Trang đơn hàng</p>
      </AuthGate>,
    );

    await waitFor(() => {
      expect(navigation.router.replace).toHaveBeenCalledWith('/admin/login?next=%2Fadmin%2Forders');
    });
  });

  it('phòng thủ: refresh trả phiên khách (server vi phạm hợp đồng, D-049) → hiện form đăng nhập, KHÔNG gọi /auth/logout', async () => {
    // Không có handler cho /auth/logout: nếu code gọi logout, setup làm test fail.
    server.use(
      http.post(apiUrl('/auth/refresh'), () =>
        HttpResponse.json({ accessToken: 'k', user: CUSTOMER }),
      ),
    );
    setLocation('/admin/login');
    const store = renderApp(<LoginScreen />);

    expect(await screen.findByLabelText('Email')).toBeTruthy();
    expect(store().getState().auth.status).toBe('anonymous');
  });

  it('fetch refresh gửi cookie (credentials: include)', async () => {
    const seen = deferred<RequestCredentials>();
    const realFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.endsWith('/auth/refresh')) seen.resolve(init?.credentials ?? 'same-origin');
      return realFetch(input, init);
    };
    try {
      server.use(
        http.post(apiUrl('/auth/refresh'), () =>
          HttpResponse.json({ accessToken: 't', user: ADMIN }),
        ),
      );
      const store = renderApp(<p>App</p>);
      expect(await seen.promise).toBe('include');
      // Chờ server trả lời xong, để request không còn bay sang test sau.
      await waitFor(() => {
        expect(store().getState().auth.status).toBe('authenticated');
      });
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('khôi phục phiên khi máy chủ không trả lời (D-045)', () => {
  it('F5 lúc server 503 → báo lỗi + Thử lại, không chuyển về login; thử lại khi server lên → vào trang', async () => {
    let refreshCalls = 0;
    let serverUp = false;
    const retryReceived = deferred();
    const releaseRetry = deferred();
    server.use(
      http.post(apiUrl('/auth/refresh'), async () => {
        refreshCalls++;
        if (!serverUp) return new HttpResponse(null, { status: 503 });
        retryReceived.resolve();
        await releaseRetry.promise; // giữ response để kiểm tra màn hình trong lúc thử lại
        return HttpResponse.json({ accessToken: 'tok', user: ADMIN });
      }),
    );
    setLocation('/admin/orders');
    const store = renderApp(
      <AuthGate>
        <p>Trang đơn hàng</p>
      </AuthGate>,
    );

    expect(await screen.findByText('Không kết nối được máy chủ')).toBeTruthy();
    // StrictMode chạy effect 2 lần nhưng vẫn 1 request; không tự lặp lại sau khi lỗi.
    expect(refreshCalls).toBe(1);
    expect(store().getState().auth.status).toBe('unknown');
    expect(navigation.router.replace).not.toHaveBeenCalled();
    expect(screen.queryByText('Trang đơn hàng')).toBeNull();

    serverUp = true;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Thử lại' }));
    await retryReceived.promise;
    // Đang thử lại: màn chờ, không còn thông báo lỗi cũ.
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByText('Không kết nối được máy chủ')).toBeNull();
    releaseRetry.resolve();

    expect(await screen.findByText('Trang đơn hàng')).toBeTruthy();
    expect(refreshCalls).toBe(2);
    expect(navigation.router.replace).not.toHaveBeenCalled();
  });

  it('mở trang login lúc mất mạng → báo lỗi thay vì form; thử lại, server nói chưa đăng nhập → hiện form', async () => {
    let online = false;
    server.use(
      http.post(apiUrl('/auth/refresh'), () =>
        online
          ? HttpResponse.json(
              { error: { code: 'UNAUTHORIZED', message: 'Thiếu token' } },
              { status: 401 },
            )
          : HttpResponse.error(),
      ),
    );
    setLocation('/admin/login');
    renderApp(<LoginScreen />);

    expect(await screen.findByText('Không kết nối được máy chủ')).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();

    online = true;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByLabelText('Email')).toBeTruthy();
  });
});

describe('logout', () => {
  it('gọi /auth/logout, kết thúc phiên; server lỗi vẫn kết thúc phiên', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(apiUrl('/auth/logout'), async ({ request }) => {
        bodies.push(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const store = makeStore({ auth: authenticated() });
    await store.dispatch(logout());
    // T23 (9): chỉ đăng xuất phiên Admin; cookie của Customer giữ nguyên.
    expect(bodies).toEqual([{ audience: 'admin' }]);
    expect(store.getState().auth.status).toBe('anonymous');

    server.use(http.post(apiUrl('/auth/logout'), () => HttpResponse.error()));
    const offline = makeStore({ auth: authenticated() });
    await offline.dispatch(logout());
    expect(offline.getState().auth.status).toBe('anonymous');
  });
});
