import type { LoginResponse } from '@shoppulse/shared-types';
import { addListener } from '@reduxjs/toolkit';
import { render } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionStarted } from '@/features/auth/authSlice';
import { logout } from '@/features/auth/session';
import { SessionBootstrap } from '@/features/auth/SessionBootstrap';
import { makeStore } from '@/store';
import { StoreProvider } from '@/store/StoreProvider';
import { api as apiUrl, server } from '@/test/msw';
import { ADMIN, authenticated } from '@/test/render';

import { emitWithAck } from './emitWithAck';
import type { FakeRealtimeClient } from './fakeRealtimeClient';
import {
  simulateOfflineRejected,
  simulateOfflineStarted,
  socketConnect,
  socketDisconnect,
  socketEmit,
  socketSetBatchWindow,
  socketSimulateOffline,
  statusChanged,
} from './socketActions';

// Mọi store trong file này (kể cả store do StoreProvider tạo) dùng chung một factory giả, để đếm
// được số client đã tạo.
const fake = vi.hoisted(() => ({ clients: [] as FakeRealtimeClient[] }));
vi.mock('./realtimeClient', async () => {
  const { FakeRealtimeClient } = await import('./fakeRealtimeClient');
  return {
    createRealtimeClient: (options: ConstructorParameters<typeof FakeRealtimeClient>[0]) => {
      const client = new FakeRealtimeClient(options);
      fake.clients.push(client);
      return client;
    },
  };
});

const SESSION: LoginResponse = { accessToken: 'tok-1', user: ADMIN };

function onlyClient(): FakeRealtimeClient {
  expect(fake.clients).toHaveLength(1);
  const [client] = fake.clients;
  if (!client) throw new Error('chưa có client');
  return client;
}

function mockAuthRoutes(refresh: () => Response = () => HttpResponse.json(SESSION)) {
  const calls = { refresh: 0, logout: 0 };
  server.use(
    http.post(apiUrl('/auth/refresh'), () => {
      calls.refresh += 1;
      return refresh();
    }),
    http.post(apiUrl('/auth/logout'), () => {
      calls.logout += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

beforeEach(() => {
  fake.clients.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('socketMiddleware: vòng đời', () => {
  it('(6) đăng nhập → connect; đăng xuất → disconnect; không bao giờ có 2 client', async () => {
    mockAuthRoutes();
    const store = makeStore();
    expect(fake.clients).toHaveLength(0);

    store.dispatch(sessionStarted(SESSION));
    const client = onlyClient();
    expect(client.connectCalls).toBe(1);

    await store.dispatch(logout());
    expect(client.disconnectCalls).toBe(1);

    store.dispatch(sessionStarted(SESSION));
    store.dispatch(socketConnect());
    store.dispatch(socketConnect());
    expect(onlyClient()).toBe(client);
    expect(client.connectCalls).toBe(4);
  });

  it('chưa đăng nhập: socket/connect không tạo client; socket/disconnect không lỗi', () => {
    const store = makeStore();
    store.dispatch(socketConnect());
    store.dispatch(socketDisconnect());
    expect(fake.clients).toHaveLength(0);
  });

  it('tokenRefreshed (vẫn authenticated) không connect lại', () => {
    const store = makeStore();
    store.dispatch(sessionStarted(SESSION));
    store.dispatch(sessionStarted({ ...SESSION, accessToken: 'tok-2' }));
    expect(onlyClient().connectCalls).toBe(1);
  });

  it('StrictMode + StoreProvider + SessionBootstrap: một client, một lần connect, một lần refresh', async () => {
    const calls = mockAuthRoutes();
    render(
      <StrictMode>
        <StoreProvider initialTheme="light">
          <SessionBootstrap />
        </StoreProvider>
      </StrictMode>,
    );

    await vi.waitFor(() => {
      expect(fake.clients).toHaveLength(1);
    });
    expect(onlyClient().connectCalls).toBe(1);
    expect(calls.refresh).toBe(1);
  });

  it('M27: callback onStatusChange chỉ đăng ký một lần qua nhiều vòng connect/disconnect; mỗi lần đổi status đúng một statusChanged', async () => {
    mockAuthRoutes();
    const store = makeStore();
    const changes: unknown[] = [];
    store.dispatch(
      addListener({
        actionCreator: statusChanged,
        effect: (action) => {
          changes.push(action.payload.status);
        },
      }),
    );
    store.dispatch(sessionStarted(SESSION));
    await store.dispatch(logout());
    store.dispatch(sessionStarted(SESSION));
    store.dispatch(socketConnect());
    const client = onlyClient();
    expect(client.statusListenerCount).toBe(1);

    client.emitStatus('reconnecting', 3);
    expect(changes).toEqual(['reconnecting']);
    expect(store.getState().connection).toMatchObject({ status: 'reconnecting', attempt: 3 });

    client.emitStatus('connected', 0);
    expect(changes).toEqual(['reconnecting', 'connected']);
    expect(store.getState().connection.lastConnectedAt).toEqual(expect.any(Number));
  });
});

describe('socketMiddleware: tuỳ chọn truyền cho RealtimeClient', () => {
  it('getToken đọc token mới nhất trong authSlice; cửa sổ batch = LIMITS.BATCH_WINDOW_MS', () => {
    const store = makeStore({ auth: authenticated('tok-a') });
    store.dispatch(socketConnect());
    const { options } = onlyClient();
    expect(options.getToken()).toBe('tok-a');
    store.dispatch(sessionStarted({ ...SESSION, accessToken: 'tok-b' }));
    expect(options.getToken()).toBe('tok-b');
    expect(options.batchWindowMs).toBe(250);
  });

  it('cờ NEXT_PUBLIC_DEMO_TOOLS bật → enableDemoTools: true; không có cờ → false', () => {
    vi.stubEnv('NEXT_PUBLIC_DEMO_TOOLS', 'true');
    const on = makeStore({ auth: authenticated() });
    on.dispatch(socketConnect());
    expect(fake.clients[0]?.options.enableDemoTools).toBe(true);

    vi.stubEnv('NEXT_PUBLIC_DEMO_TOOLS', '');
    const off = makeStore({ auth: authenticated() });
    off.dispatch(socketConnect());
    expect(fake.clients[1]?.options.enableDemoTools).toBe(false);
  });

  it('URL lấy từ NEXT_PUBLIC_WS_URL', () => {
    vi.stubEnv('NEXT_PUBLIC_WS_URL', 'https://ws.example.test');
    const store = makeStore({ auth: authenticated() });
    store.dispatch(socketConnect());
    expect(onlyClient().options.url).toBe('https://ws.example.test');
  });

  it.each([
    ['200 phiên admin → true, store có token mới', () => HttpResponse.json(SESSION), true],
    ['401 → false', () => new HttpResponse(null, { status: 401 }), false],
    [
      '503 → unavailable (không đăng xuất)',
      () => new HttpResponse(null, { status: 503 }),
      'unavailable',
    ],
    ['lỗi mạng → unavailable', () => HttpResponse.error(), 'unavailable'],
  ] as const)('refreshToken: %s', async (_label, respond, expected) => {
    mockAuthRoutes(respond);
    const store = makeStore({ auth: authenticated('old') });
    store.dispatch(socketConnect());

    await expect(onlyClient().options.refreshToken()).resolves.toBe(expected);
    expect(store.getState().auth).toMatchObject({
      status: 'authenticated',
      accessToken: expected === true ? 'tok-1' : 'old',
    });
  });

  it('refreshToken của socket và request REST dùng chung một lần /auth/refresh (mutex T07)', async () => {
    const calls = mockAuthRoutes();
    const store = makeStore({ auth: authenticated('old') });
    store.dispatch(socketConnect());
    const { options } = onlyClient();

    await Promise.all([options.refreshToken(), options.refreshToken()]);
    expect(calls.refresh).toBe(1);
  });

  it('onAuthFailed → logout: gọi /auth/logout, kết thúc phiên, ngắt socket', async () => {
    const calls = mockAuthRoutes();
    const store = makeStore({ auth: authenticated() });
    store.dispatch(socketConnect());
    const client = onlyClient();

    client.options.onAuthFailed();

    await vi.waitFor(() => {
      expect(store.getState().auth.status).toBe('anonymous');
    });
    expect(calls.logout).toBe(1);
    expect(client.disconnectCalls).toBe(1);
  });
});

describe('socketMiddleware: lỗi trong callback không thành unhandled rejection (F2)', () => {
  /** Store mà mọi dispatch tới reducer đều ném lỗi (listener của store ném). */
  function storeThatThrows(onListenerError: (error: unknown) => void) {
    const store = makeStore({ auth: authenticated(), realtime: { onListenerError } });
    store.dispatch(socketConnect());
    const boom = new Error('boom');
    store.subscribe(() => {
      throw boom;
    });
    return { client: onlyClient(), boom };
  }

  it('onAuthFailed: dispatch ném → không ném ra client, lỗi tới onListenerError', async () => {
    mockAuthRoutes();
    const onListenerError = vi.fn();
    const { client, boom } = storeThatThrows(onListenerError);

    expect(() => {
      client.options.onAuthFailed();
    }).not.toThrow();
    await vi.waitFor(() => {
      expect(onListenerError).toHaveBeenCalledWith(boom);
    });
  });

  it('refreshToken: dispatch ném → resolve false (D-051), lỗi tới onListenerError', async () => {
    mockAuthRoutes();
    const onListenerError = vi.fn();
    const { client, boom } = storeThatThrows(onListenerError);

    await expect(client.options.refreshToken()).resolves.toBe(false);
    expect(onListenerError).toHaveBeenCalledWith(boom);
  });

  it('onListenerError của client là hàm của app', () => {
    const onListenerError = vi.fn();
    const store = makeStore({ auth: authenticated(), realtime: { onListenerError } });
    store.dispatch(socketConnect());
    expect(onlyClient().options.onListenerError).toBe(onListenerError);
  });
});

describe('socket/emitWithAck', () => {
  const request = {
    event: 'chat:send' as const,
    payload: { conversationId: 'cv_1', text: 'xin chào', clientId: 'c-1' },
  };

  it('chưa có client → UNAVAILABLE / NOT_CONNECTED, không ném', async () => {
    const store = makeStore();
    await expect(store.dispatch(emitWithAck(request)).unwrap()).resolves.toEqual({
      ok: false,
      error: { code: 'UNAVAILABLE', message: 'NOT_CONNECTED' },
    });
  });

  it('có client → chuyển đúng sự kiện và payload, trả kết quả ack', async () => {
    const store = makeStore({ auth: authenticated() });
    store.dispatch(socketConnect());
    const client = onlyClient();
    const message = {
      id: 'm_1',
      conversationId: 'cv_1',
      sender: 'admin' as const,
      text: 'xin chào',
      clientId: 'c-1',
      createdAt: '2026-12-16T03:00:00.000Z',
      readAt: null,
    };
    client.ackReplies['chat:send'] = { ok: true, data: message };

    await expect(store.dispatch(emitWithAck(request)).unwrap()).resolves.toEqual({
      ok: true,
      data: message,
    });
    expect(client.emitted).toEqual([{ event: 'chat:send', payload: request.payload }]);
  });
});

describe('socket/emit (sự kiện không ack, T15)', () => {
  it('có client → client.emit đúng sự kiện và payload, theo thứ tự', () => {
    const store = makeStore({ auth: authenticated() });
    store.dispatch(socketConnect());
    const client = onlyClient();

    store.dispatch(
      socketEmit({ event: 'chat:typing', payload: { conversationId: 'cv_1', isTyping: true } }),
    );
    store.dispatch(socketEmit({ event: 'chat:read', payload: { conversationId: 'cv_1' } }));

    expect(client.sent).toEqual([
      { event: 'chat:typing', payload: { conversationId: 'cv_1', isTyping: true } },
      { event: 'chat:read', payload: { conversationId: 'cv_1' } },
    ]);
  });

  it('(E16) chưa có client → không ném, không tạo client, tin bị bỏ (D-050)', () => {
    const store = makeStore();
    expect(() =>
      store.dispatch(socketEmit({ event: 'chat:read', payload: { conversationId: 'cv_1' } })),
    ).not.toThrow();
    expect(fake.clients).toHaveLength(0);
  });
});

/** Ghi lại type của mọi action đi qua store (để thấy action kết quả của middleware). */
function recordActions(store: ReturnType<typeof makeStore>) {
  const seen: { type: string; payload?: unknown }[] = [];
  store.dispatch(
    addListener({
      predicate: () => true,
      effect: (action) => {
        seen.push(action as { type: string; payload?: unknown });
      },
    }),
  );
  return seen;
}

describe('socket/simulateOffline (T16)', () => {
  it('chưa có client → simulateOfflineRejected, không tạo client', () => {
    const store = makeStore();
    const seen = recordActions(store);
    store.dispatch(socketSimulateOffline(10_000));
    expect(fake.clients).toHaveLength(0);
    expect(seen.map((action) => action.type)).toContain(simulateOfflineRejected.type);
    expect(seen.map((action) => action.type)).not.toContain(simulateOfflineStarted.type);
  });

  it('client trả true → gọi simulateOffline(ms) đúng một lần, dispatch started với endsAt = now + ms', () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const store = makeStore({ auth: authenticated() });
      store.dispatch(socketConnect());
      const client = onlyClient();
      client.simulateOfflineResult = true;
      const seen = recordActions(store);

      store.dispatch(socketSimulateOffline(10_000));

      expect(client.simulateOfflineCalls).toEqual([10_000]);
      const started = seen.find((action) => action.type === simulateOfflineStarted.type);
      expect(started?.payload).toEqual({ ms: 10_000, endsAt: 1_010_000 });
      expect(seen.map((action) => action.type)).not.toContain(simulateOfflineRejected.type);
    } finally {
      vi.useRealTimers();
    }
  });

  it('client trả false (chưa connected / demo tools tắt) → rejected, không started', () => {
    const store = makeStore({ auth: authenticated() });
    store.dispatch(socketConnect());
    const client = onlyClient();
    const seen = recordActions(store);

    store.dispatch(socketSimulateOffline(10_000));

    expect(client.simulateOfflineCalls).toEqual([10_000]);
    expect(seen.map((action) => action.type)).toContain(simulateOfflineRejected.type);
    expect(seen.map((action) => action.type)).not.toContain(simulateOfflineStarted.type);
  });
});

describe('socket/setBatchWindow (T16)', () => {
  it('đặt TRƯỚC khi có client → client tạo sau dùng đúng cửa sổ, không gọi setBatchWindow thừa', () => {
    const store = makeStore({ auth: authenticated() });
    store.dispatch(socketSetBatchWindow(0));
    expect(fake.clients).toHaveLength(0);

    store.dispatch(socketConnect());
    const client = onlyClient();
    expect(client.options.batchWindowMs).toBe(0);
    expect(client.batchWindowCalls).toEqual([]);
  });

  it('có client → chuyển cho client.setBatchWindow theo thứ tự', () => {
    const store = makeStore({ auth: authenticated() });
    store.dispatch(socketConnect());
    const client = onlyClient();

    store.dispatch(socketSetBatchWindow(0));
    store.dispatch(socketSetBatchWindow(250));

    expect(client.batchWindowCalls).toEqual([0, 250]);
  });
});
