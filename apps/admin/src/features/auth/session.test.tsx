import { addListener, isAnyOf, type UnknownAction } from '@reduxjs/toolkit';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { makeStore, type AppStore } from '@/store';
import { StoreProvider } from '@/store/StoreProvider';
import { useAppStore } from '@/store/hooks';
import { enableRtlFakeTimers } from '@/test/fakeTimers';
import { api as apiUrl, deferred, server } from '@/test/msw';
import { navigation, setLocation } from '@/test/navigation';
import { ADMIN, CUSTOMER, authenticated } from '@/test/render';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { AuthGate } from './AuthGate';
import {
  sessionEnded,
  sessionRestoreUnavailable,
  sessionRestoreWaking,
  sessionStarted,
} from './authSlice';
import { LoginScreen } from './LoginScreen';
import { SessionBootstrap } from './SessionBootstrap';
import { RESTORE_RETRY_DELAYS_MS, logout } from './session';

const WAKING = 'Máy chủ đang khởi động, tự thử lại…';

/** Giống app thật: StrictMode (effect chạy 2 lần ở dev) + StoreProvider + SessionBootstrap. */
function renderApp(children: React.ReactNode) {
  let storeRef: ReturnType<typeof useAppStore> | null = null;
  function CaptureStore() {
    storeRef = useAppStore();
    return null;
  }
  const view = render(
    <StrictMode>
      <StoreProvider initialTheme="light">
        <CaptureStore />
        <SessionBootstrap />
        <ThemeProvider>{children}</ThemeProvider>
      </StoreProvider>
    </StrictMode>,
  );
  const getStore = () => {
    if (!storeRef) throw new Error('store chưa sẵn sàng');
    return storeRef;
  };
  return Object.assign(getStore, { unmount: view.unmount });
}

const isRestoreStep = isAnyOf(
  sessionRestoreWaking,
  sessionRestoreUnavailable,
  sessionStarted,
  sessionEnded,
);

/**
 * Ghi lại kết quả từng lần thử khôi phục (hẹn thử lại, hết lượt, vào app, về login) theo thứ tự
 * dispatch. `until(n)` chờ tới khi có đủ n bước: chờ sự kiện trong store, không chờ theo thời gian.
 * Đăng ký ngay sau render, trước khi response đầu tiên có thể về (MSW trả lời bất đồng bộ).
 */
function recordRestoreSteps(store: AppStore) {
  const list: UnknownAction[] = [];
  const waiters: { count: number; resolve: () => void }[] = [];
  store.dispatch(
    addListener({
      predicate: (action) => isRestoreStep(action),
      effect: (action) => {
        list.push(action);
        for (const waiter of waiters.filter((item) => list.length >= item.count)) {
          waiters.splice(waiters.indexOf(waiter), 1);
          waiter.resolve();
        }
      },
    }),
  );
  return {
    list,
    until(count: number): Promise<void> {
      if (list.length >= count) return Promise.resolve();
      return new Promise((resolve) => {
        waiters.push({ count, resolve });
      });
    },
  };
}

/** Tua đồng hồ giả (đã bật bằng `enableRtlFakeTimers`) và xả microtask trong `act`. */
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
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

describe('khôi phục phiên khi máy chủ không trả lời: tự thử lại có giới hạn (D-045, D-116)', () => {
  // Thời gian ở đây là một phần của kịch bản (lịch 3/6/10/15/20 giây của D-116), nên dùng đồng hồ
  // giả và tua đúng từng mốc. Kết quả mỗi lần thử được chờ bằng action trong store
  // (`recordRestoreSteps`), không chờ theo thời gian; không dùng `waitFor`/`findBy` ở đây vì khi
  // đồng hồ giả bật, chúng tự tua 50 ms mỗi vòng và làm lệch mốc.
  const totalDelay = RESTORE_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0);

  it('2 lần lỗi mạng rồi 200 → "đang khởi động" rồi vào app; đúng 3 request, thử lại sau 3 s và 6 s', async () => {
    enableRtlFakeTimers();
    let refreshCalls = 0;
    server.use(
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return refreshCalls <= 2
          ? HttpResponse.error()
          : HttpResponse.json({ accessToken: 'tok', user: ADMIN });
      }),
    );
    setLocation('/admin');
    const store = renderApp(
      <AuthGate>
        <p>Trang tổng quan</p>
      </AuthGate>,
    );
    const steps = recordRestoreSteps(store());

    await act(() => steps.until(1));
    expect(steps.list).toEqual([sessionRestoreWaking({ retry: 1, delayMs: 3_000 })]);
    expect(screen.getByRole('status').textContent).toContain(WAKING);
    expect(screen.queryByText('Không kết nối được máy chủ')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
    expect(navigation.router.replace).not.toHaveBeenCalled();

    // Chưa tới 3 s: chưa thử lại.
    await advance(2_999);
    expect(refreshCalls).toBe(1);
    await advance(1);
    await act(() => steps.until(2));
    expect(refreshCalls).toBe(2);
    expect(steps.list[1]).toEqual(sessionRestoreWaking({ retry: 2, delayMs: 6_000 }));
    expect(screen.getByRole('status').textContent).toContain(WAKING);

    await advance(5_999);
    expect(refreshCalls).toBe(2);
    await advance(1);
    await act(() => steps.until(3));

    expect(screen.getByText('Trang tổng quan')).toBeTruthy();
    expect(refreshCalls).toBe(3);
    expect(store().getState().auth).toEqual(authenticated('tok'));
    expect(navigation.router.replace).not.toHaveBeenCalled();
  });

  it('server 503 cả 1 lần đầu + 5 lần thử lại → "Không kết nối được máy chủ" + Thử lại, không có request thứ 7; Thử lại → chuỗi mới', async () => {
    enableRtlFakeTimers();
    let refreshCalls = 0;
    let serverUp = false;
    server.use(
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return serverUp
          ? HttpResponse.json({ accessToken: 'tok', user: ADMIN })
          : new HttpResponse(null, { status: 503 });
      }),
    );
    setLocation('/admin/orders');
    const store = renderApp(
      <AuthGate>
        <p>Trang đơn hàng</p>
      </AuthGate>,
    );
    const steps = recordRestoreSteps(store());

    await act(() => steps.until(1));
    for (const [index, delayMs] of RESTORE_RETRY_DELAYS_MS.entries()) {
      // Trong suốt chuỗi: chưa báo lỗi, không có nút, không về login, không lộ nội dung.
      expect(screen.getByRole('status').textContent).toContain(WAKING);
      expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
      await advance(delayMs);
      await act(() => steps.until(index + 2));
    }

    // Đếm theo D-116: 1 lần đầu + 5 lần thử lại = 6 request.
    expect(refreshCalls).toBe(6);
    expect(screen.getByText('Không kết nối được máy chủ')).toBeTruthy();
    expect(screen.queryByText(WAKING)).toBeNull();
    expect(store().getState().auth.status).toBe('unknown');
    expect(navigation.router.replace).not.toHaveBeenCalled();
    expect(screen.queryByText('Trang đơn hàng')).toBeNull();

    // Hết lượt thì dừng hẳn: tua thêm 60 s không có lần thử lại thứ 6 (request thứ 7).
    await advance(60_000);
    expect(refreshCalls).toBe(6);
    expect(steps.list).toHaveLength(6);

    // "Thử lại" bắt đầu chuỗi mới: thử ngay, lỗi thì lại hẹn 3 s (đếm lại từ lần thử lại 1).
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByRole('button', { name: 'Thử lại' }));
    await act(() => steps.until(7));
    expect(refreshCalls).toBe(7);
    expect(steps.list[6]).toEqual(sessionRestoreWaking({ retry: 1, delayMs: 3_000 }));
    expect(screen.getByRole('status').textContent).toContain(WAKING);
    expect(screen.queryByText('Không kết nối được máy chủ')).toBeNull();

    serverUp = true;
    await advance(3_000);
    await act(() => steps.until(8));
    expect(screen.getByText('Trang đơn hàng')).toBeTruthy();
    expect(refreshCalls).toBe(8);
    expect(navigation.router.replace).not.toHaveBeenCalled();
  });

  it('lỗi rồi 401 → về trang đăng nhập, không thử lại nữa', async () => {
    enableRtlFakeTimers();
    let refreshCalls = 0;
    server.use(
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return refreshCalls === 1
          ? new HttpResponse(null, { status: 502 })
          : HttpResponse.json(
              { error: { code: 'UNAUTHORIZED', message: 'Thiếu token' } },
              { status: 401 },
            );
      }),
    );
    setLocation('/admin/orders');
    const store = renderApp(
      <AuthGate>
        <p>Trang đơn hàng</p>
      </AuthGate>,
    );
    const steps = recordRestoreSteps(store());

    await act(() => steps.until(1));
    await advance(3_000);
    await act(() => steps.until(2));

    expect(steps.list[1]).toEqual(sessionEnded());
    expect(store().getState().auth.status).toBe('anonymous');
    expect(navigation.router.replace).toHaveBeenCalledWith('/admin/login?next=%2Fadmin%2Forders');
    await advance(60_000);
    expect(refreshCalls).toBe(2);
    expect(steps.list).toHaveLength(2);
  });

  it('mở trang login lúc mất mạng → "đang khởi động" rồi báo lỗi, không hiện form; Thử lại, server nói chưa đăng nhập → hiện form', async () => {
    enableRtlFakeTimers();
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
    const store = renderApp(<LoginScreen />);
    const steps = recordRestoreSteps(store());

    await act(() => steps.until(1));
    expect(screen.getByRole('status').textContent).toContain(WAKING);
    expect(screen.queryByLabelText('Email')).toBeNull();
    await advance(totalDelay);
    await act(() => steps.until(6));
    expect(screen.getByText('Không kết nối được máy chủ')).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();

    online = true;
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByRole('button', { name: 'Thử lại' }));
    await act(() => steps.until(7));

    expect(screen.getByLabelText('Email')).toBeTruthy();
  });

  it('StrictMode: một chuỗi thử lại duy nhất (mỗi bước đúng một action, mỗi lần thử đúng một request)', async () => {
    enableRtlFakeTimers();
    let refreshCalls = 0;
    server.use(
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return HttpResponse.error();
      }),
    );
    // renderApp bọc StrictMode: effect của SessionBootstrap chạy mount → cleanup → mount.
    const store = renderApp(<p>App</p>);
    const steps = recordRestoreSteps(store());

    await act(() => steps.until(1));
    expect(refreshCalls).toBe(1);
    for (const [index, delayMs] of RESTORE_RETRY_DELAYS_MS.entries()) {
      await advance(delayMs);
      await act(() => steps.until(index + 2));
      expect(refreshCalls).toBe(index + 2);
    }
    // Chuỗi nhân đôi sẽ dispatch mỗi bước hai lần (mutex D-104 gộp request nên chỉ đếm request
    // không thấy được), nên kiểm cả dãy action.
    await advance(60_000);
    expect(steps.list).toEqual([
      ...RESTORE_RETRY_DELAYS_MS.map((delayMs, index) =>
        sessionRestoreWaking({ retry: index + 1, delayMs }),
      ),
      sessionRestoreUnavailable(),
    ]);
    expect(refreshCalls).toBe(6);
  });

  it('unmount trong lúc chờ thử lại → huỷ hẹn giờ, không có request nào nữa', async () => {
    enableRtlFakeTimers();
    let refreshCalls = 0;
    server.use(
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return HttpResponse.error();
      }),
    );
    const store = renderApp(<p>App</p>);
    const steps = recordRestoreSteps(store());
    await act(() => steps.until(1));

    store.unmount();
    await advance(60_000);

    expect(refreshCalls).toBe(1);
    expect(steps.list).toHaveLength(1);
  });

  it('sessionEnded trong lúc chờ thử lại → về trang đăng nhập, không thử lại nữa', async () => {
    enableRtlFakeTimers();
    let refreshCalls = 0;
    server.use(
      http.post(apiUrl('/auth/refresh'), () => {
        refreshCalls++;
        return HttpResponse.error();
      }),
    );
    setLocation('/admin/login');
    const store = renderApp(<LoginScreen />);
    const steps = recordRestoreSteps(store());
    await act(() => steps.until(1));

    act(() => {
      store().dispatch(sessionEnded());
    });
    await advance(60_000);

    expect(refreshCalls).toBe(1);
    expect(steps.list).toEqual([
      sessionRestoreWaking({ retry: 1, delayMs: 3_000 }),
      sessionEnded(),
    ]);
    expect(screen.getByLabelText('Email')).toBeTruthy();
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
