import { render, screen, waitFor } from '@testing-library/react';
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

  it('cookie là phiên khách (dùng chung với Customer, D-043) → hiện form đăng nhập, KHÔNG gọi /auth/logout', async () => {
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

describe('logout', () => {
  it('gọi /auth/logout, kết thúc phiên; server lỗi vẫn kết thúc phiên', async () => {
    let logoutCalls = 0;
    server.use(
      http.post(apiUrl('/auth/logout'), () => {
        logoutCalls++;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const store = makeStore({ auth: authenticated() });
    await store.dispatch(logout());
    expect(logoutCalls).toBe(1);
    expect(store.getState().auth.status).toBe('anonymous');

    server.use(http.post(apiUrl('/auth/logout'), () => HttpResponse.error()));
    const offline = makeStore({ auth: authenticated() });
    await offline.dispatch(logout());
    expect(offline.getState().auth.status).toBe('anonymous');
  });
});
