import { RealtimeClient } from '@shoppulse/realtime-client';
import { act, render, renderHook } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { StrictMode, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Providers } from '@/app/providers';
import { createRealtimeClient } from '@/lib/realtime/createRealtimeClient';
import { AuthProbe, createAuthLog } from '@/test/authProbe';
import { fakeClients, onlyFakeClient } from '@/test/FakeRealtimeClient';
import { api, recordRequests, refreshOk, refreshRejected, server } from '@/test/msw';
import { renderApp } from '@/test/renderApp';

import { AppThemeProvider } from '@/theme/AppThemeProvider';

import { AuthProvider, useAuth, useAuthSession } from './AuthContext';
import { LocaleProvider } from './LocaleContext';
import { SocketProvider, useConnectionStatus, useSocket } from './SocketContext';

/** Chờ microtask (disconnect được hẹn bằng `queueMicrotask`, SocketController). */
const flushMicrotasks = () =>
  act(async () => {
    await Promise.resolve();
  });

type IoFactory = NonNullable<ConstructorParameters<typeof RealtimeClient>[1]>;

/**
 * `ioFactory` giả cho `RealtimeClient` thật: không mở mạng, chỉ đếm số lần `socket.connect()` (mỗi
 * lần là một handshake gửi tới server).
 */
function createCountingIo() {
  const stats = { handshakes: 0, closes: 0 };
  const factory = () => {
    const socket = {
      connected: false,
      active: false,
      sendBuffer: [],
      io: { on: () => socket.io },
      on: () => socket,
      emit: () => socket,
      timeout: () => socket,
      connect: () => {
        stats.handshakes += 1;
        socket.active = true;
        return socket;
      },
      disconnect: () => {
        stats.closes += 1;
        socket.active = false;
        return socket;
      },
    };
    return socket;
  };
  // Socket giả chỉ có phần RealtimeClient dùng tới; kiểu đầy đủ của socket.io-client không cần ở đây.
  return { stats, factory: factory as unknown as IoFactory };
}

/**
 * SocketProvider **mount** khi phiên đã `authenticated` (ví dụ subtree được mount lại mà AuthProvider
 * giữ nguyên). Trong cây của app, SocketProvider mount lúc `unknown` nên effect kết nối chạy ở lần
 * cập nhật, không bị StrictMode chạy đôi; ca này mới là ca StrictMode chạy effect kết nối hai lần
 * (mount → cleanup → mount).
 */
function MountSocketWhenAuthenticated({ children }: { children?: ReactNode }) {
  const { status } = useAuth();
  return status === 'authenticated' ? <SocketProvider>{children}</SocketProvider> : null;
}

function renderLateSocket() {
  server.use(refreshOk('tok-1'));
  const log = createAuthLog();
  const view = render(
    <StrictMode>
      <AppThemeProvider>
        <LocaleProvider>
          <AuthProvider>
            <AuthProbe log={log} />
            <MountSocketWhenAuthenticated />
          </AuthProvider>
        </LocaleProvider>
      </AppThemeProvider>
    </StrictMode>,
  );
  return { log, view };
}

async function renderAuthenticated(options: { strict?: boolean } = {}) {
  server.use(refreshOk('tok-1'));
  const log = createAuthLog();
  const view = renderApp(<AuthProbe log={log} />, options);
  await log.until('authenticated:pending');
  await flushMicrotasks();
  return { log, view };
}

describe('SocketProvider: một kết nối, an toàn với StrictMode', () => {
  it('StrictMode + đã đăng nhập: 1 client, đúng 1 connect(), không disconnect', async () => {
    await renderAuthenticated({ strict: true });
    const client = onlyFakeClient();
    expect(client.connectCalls).toBe(1);
    expect(client.disconnectCalls).toBe(0);
  });

  it('StrictMode chạy đôi effect kết nối (mount khi đã đăng nhập): vẫn đúng 1 connect(), 0 disconnect', async () => {
    const { log, view } = renderLateSocket();
    await log.until('authenticated:pending');
    await flushMicrotasks();
    const client = onlyFakeClient();
    expect(client.connectCalls).toBe(1);
    expect(client.disconnectCalls).toBe(0);
    view.unmount();
    await flushMicrotasks();
    expect(client.disconnectCalls).toBe(1);
  });

  it('RealtimeClient thật + io giả, StrictMode chạy đôi effect: đúng 1 handshake, không đóng handshake nào', async () => {
    const io = createCountingIo();
    vi.mocked(createRealtimeClient).mockImplementationOnce(
      (options) => new RealtimeClient(options, io.factory),
    );
    const { log, view } = renderLateSocket();
    await log.until('authenticated:pending');
    await flushMicrotasks();
    expect(io.stats).toEqual({ handshakes: 1, closes: 0 });
    view.unmount();
    await flushMicrotasks();
    expect(io.stats).toEqual({ handshakes: 1, closes: 1 });
  });

  it('RealtimeClient thật + io giả, app StrictMode: đúng 1 handshake, không đóng handshake nào', async () => {
    const io = createCountingIo();
    vi.mocked(createRealtimeClient).mockImplementationOnce(
      (options) => new RealtimeClient(options, io.factory),
    );
    const { view } = await renderAuthenticated({ strict: true });
    expect(io.stats).toEqual({ handshakes: 1, closes: 0 });
    view.unmount();
    await flushMicrotasks();
    expect(io.stats).toEqual({ handshakes: 1, closes: 1 });
  });

  it('chưa đăng nhập (đang khôi phục, hoặc 401) → không connect', async () => {
    server.use(refreshRejected());
    const log = createAuthLog();
    renderApp(<AuthProbe log={log} />, { strict: true });
    expect(fakeClients.every((client) => client.connectCalls === 0)).toBe(true);
    await log.until('anonymous:pending');
    await flushMicrotasks();
    expect(fakeClients.every((client) => client.connectCalls === 0)).toBe(true);
  });

  it('unmount → disconnect', async () => {
    const { view } = await renderAuthenticated({ strict: true });
    view.unmount();
    await flushMicrotasks();
    expect(onlyFakeClient().disconnectCalls).toBe(1);
  });

  it('client tạo với token mới nhất; refreshToken map kết quả refresh (true / false / unavailable)', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <StrictMode>
        <Providers>{children}</Providers>
      </StrictMode>
    );
    server.use(refreshOk('tok-1'));
    const { result } = renderHook(() => ({ auth: useAuth(), session: useAuthSession() }), {
      wrapper,
    });
    await vi.waitFor(() => {
      expect(result.current.auth.status).toBe('authenticated');
    });
    const { options } = onlyFakeClient();
    expect(options.getToken()).toBe('tok-1');

    server.use(refreshOk('tok-2'));
    expect(await options.refreshToken()).toBe(true);
    expect(options.getToken()).toBe('tok-2');

    server.use(http.post(api('/auth/refresh'), () => new HttpResponse(null, { status: 503 })));
    expect(await options.refreshToken()).toBe('unavailable');
    expect(options.getToken()).toBe('tok-2');

    server.use(refreshRejected());
    expect(await options.refreshToken()).toBe(false);
  });

  it('onAuthFailed → đăng xuất (logout có audience customer) và ngắt kết nối', async () => {
    const requests = recordRequests();
    const { log } = await renderAuthenticated();
    server.use(
      http.post(api('/auth/logout'), async ({ request }) => {
        await requests.record(request);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const client = onlyFakeClient();
    act(() => {
      client.options.onAuthFailed();
    });
    await log.until('anonymous:pending');
    await flushMicrotasks();
    expect(requests.to('/auth/logout').map((entry) => entry.body)).toEqual([
      { audience: 'customer' },
    ]);
    expect(client.disconnectCalls).toBe(1);
  });
});

describe('SocketContext API', () => {
  it('subscribe / subscribeResync đăng ký vào client; huỷ được; emitWithAck chuyển tới client', async () => {
    server.use(refreshOk('tok-1'));
    const { result } = renderHook(() => ({ socket: useSocket(), status: useConnectionStatus() }), {
      wrapper: Providers,
    });
    const handler = vi.fn();
    const off = result.current.socket.subscribe('order:updated', handler);
    const client = onlyFakeClient();
    expect(client.listenerCount('order:updated')).toBe(1);
    off();
    expect(client.listenerCount('order:updated')).toBe(0);

    const resync = vi.fn();
    const offResync = result.current.socket.subscribeResync(resync);
    client.emitResync();
    offResync();
    client.emitResync();
    expect(resync).toHaveBeenCalledTimes(1);

    const ack = await result.current.socket.emitWithAck('chat:send', {
      conversationId: 'cv1',
      clientId: 'c1',
      text: 'hi',
    });
    expect(ack.ok).toBe(false);
    expect(client.emitted).toEqual([
      { event: 'chat:send', payload: { conversationId: 'cv1', clientId: 'c1', text: 'hi' } },
    ]);

    act(() => {
      client.emitStatus('reconnecting', 2);
    });
    expect(result.current.status).toEqual({ status: 'reconnecting', attempt: 2 });
  });
});

describe('SocketContext: subscribeReconnect (D-123)', () => {
  it('gọi khi chuyển sang connected từ trạng thái khác; không gọi khi vẫn connected hay chỉ attempt đổi; huỷ được', () => {
    server.use(refreshOk('tok-1'));
    const { result } = renderHook(() => useSocket(), { wrapper: Providers });
    const reconnect = vi.fn();
    const off = result.current.subscribeReconnect(reconnect);
    const client = onlyFakeClient();
    const status = (...steps: [Parameters<typeof client.emitStatus>[0], number?][]) => {
      act(() => {
        for (const [step, attempt] of steps) client.emitStatus(step, attempt);
      });
    };

    status(['connecting'], ['connected']);
    expect(reconnect).toHaveBeenCalledTimes(1);
    status(['connected']);
    expect(reconnect).toHaveBeenCalledTimes(1);
    status(['reconnecting', 1], ['reconnecting', 2]);
    expect(reconnect).toHaveBeenCalledTimes(1);
    status(['connected']);
    expect(reconnect).toHaveBeenCalledTimes(2);
    status(['offline'], ['connected']);
    expect(reconnect).toHaveBeenCalledTimes(3);

    off();
    status(['reconnecting', 1], ['connected']);
    expect(reconnect).toHaveBeenCalledTimes(3);
  });
});
