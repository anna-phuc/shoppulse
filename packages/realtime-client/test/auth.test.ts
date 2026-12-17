import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ConnectionStatus } from '../src';
import {
  cleanup,
  createTestClient,
  QUIET_WINDOW_MS,
  startServer,
  type TestClient,
} from './helpers/client';
import { createIoSpy } from './helpers/io-spy';
import { captureProcessErrors } from './helpers/process-errors';
import type { TestServer } from './helpers/test-server';
import {
  type Deferred,
  deferred,
  drainMicrotasks,
  nextConnectError,
  recordStatuses,
  sleepReal,
  waitForStatus,
  withTimeout,
} from './helpers/wait';

afterEach(cleanup);

describe('token gửi khi (re)connect', () => {
  it('3. token đổi giữa 2 lần kết nối → lần sau gửi token mới', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const { client, setToken } = createTestClient(server);
    client.connect();
    expect((await server.waitForHandshake(1)).token).toBe('token-1');
    await waitForStatus(client, 'connected');

    await server.stop();
    await waitForStatus(client, 'reconnecting');
    setToken('token-2');
    await server.restart();

    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-2', accepted: true });
    await waitForStatus(client, 'connected');
  });
});

describe('connect_error UNAUTHORIZED', () => {
  it('4. refreshToken được gọi đúng 1 lần → kết nối lại thành công với token mới', async () => {
    const server = await startServer({ tokens: ['token-2'] });
    const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server);
    const refreshCalled = deferred<undefined>();
    const refreshResult = deferred<boolean>();
    refreshToken.mockImplementation(() => {
      refreshCalled.resolve(undefined);
      return refreshResult.promise;
    });

    client.connect();
    await refreshCalled.promise;
    // Refresh đang chờ: client chưa được thử lại bằng token cũ.
    expect(server.handshakes).toEqual([{ token: 'token-1', accepted: false }]);
    setToken('token-2');
    refreshResult.resolve(true);

    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-2', accepted: true });
    await waitForStatus(client, 'connected');

    expect(server.handshakes).toHaveLength(2);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(onAuthFailed).not.toHaveBeenCalled();
  });

  it('4b. refresh trả true nhưng vẫn UNAUTHORIZED lần 2 liên tiếp → onAuthFailed 1 lần, offline', async () => {
    const server = await startServer({ tokens: [] });
    const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server);
    refreshToken.mockImplementation(() => {
      setToken('token-2');
      return Promise.resolve(true);
    });

    client.connect();
    await waitForStatus(client, 'offline');
    // Khoảng lặng: không được thử handshake thứ ba hay refresh thêm.
    await sleepReal(QUIET_WINDOW_MS);

    expect(server.handshakes).toEqual([
      { token: 'token-1', accepted: false },
      { token: 'token-2', accepted: false },
    ]);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(client.status).toBe('offline');
  });

  it('5. refresh trả false → onAuthFailed, status offline, không thử kết nối nữa', async () => {
    const server = await startServer({ tokens: [] });
    const { client, refreshToken, onAuthFailed } = createTestClient(server);
    refreshToken.mockResolvedValue(false);

    client.connect();
    await waitForStatus(client, 'offline');
    // Khoảng lặng: không được có handshake nào sau lần bị từ chối.
    await sleepReal(QUIET_WINDOW_MS);

    expect(server.handshakes).toHaveLength(1);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(client.status).toBe('offline');
  });

  it('5b. refreshToken ném lỗi → onAuthFailed 1 lần, offline', async () => {
    const server = await startServer({ tokens: [] });
    const { client, refreshToken, onAuthFailed } = createTestClient(server);
    refreshToken.mockRejectedValue(new Error('mạng lỗi'));

    client.connect();
    await waitForStatus(client, 'offline');

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(server.handshakes).toHaveLength(1);
  });

  it('M23. app gọi disconnect() ngay trong onAuthFailed (đăng xuất) → kết thúc idle, không kết nối lại', async () => {
    const server = await startServer({ tokens: [] });
    const { client, refreshToken, onAuthFailed } = createTestClient(server);
    refreshToken.mockResolvedValue(false);
    onAuthFailed.mockImplementation(() => {
      client.disconnect();
    });

    client.connect();
    await waitForStatus(client, 'idle');
    // Khoảng lặng: không được có status nào (ví dụ offline) báo muộn sau idle, hay handshake lại.
    await sleepReal(QUIET_WINDOW_MS);

    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(client.status).toBe('idle');
    expect(server.handshakes).toHaveLength(1);
  });
});

describe('server ngắt với lý do "io server disconnect" (token hết hạn, D-030)', () => {
  it('10. reconnecting → refreshToken đúng 1 lần → kết nối lại với token mới', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server);
    const refreshCalled = deferred<undefined>();
    const refreshResult = deferred<boolean>();
    let statusDuringRefresh: ConnectionStatus | undefined;
    refreshToken.mockImplementation(() => {
      statusDuringRefresh = client.status;
      refreshCalled.resolve(undefined);
      return refreshResult.promise;
    });
    client.connect();
    await waitForStatus(client, 'connected');
    const statuses = recordStatuses(client);

    server.revoke('token-1');
    server.kickAll();
    await refreshCalled.promise;
    // Refresh đang chờ: chưa có handshake nào sau lần kết nối đầu (không thử lại bằng token cũ).
    expect(server.handshakes).toHaveLength(1);
    setToken('token-2');
    refreshResult.resolve(true);

    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-2', accepted: true });
    await waitForStatus(client, 'connected');
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(statusDuringRefresh).toBe('reconnecting');
    expect(statuses[0]?.[0]).toBe('reconnecting');
    expect(statuses.at(-1)).toEqual(['connected', 0]);
    expect(onAuthFailed).not.toHaveBeenCalled();
  });

  it('10b. disconnect() thủ công → không refresh, không kết nối lại', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client, refreshToken } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');

    client.disconnect();
    await server.waitForDisconnects(1);
    // Khoảng lặng: không được refresh hay handshake lại.
    await sleepReal(QUIET_WINDOW_MS);

    expect(refreshToken).not.toHaveBeenCalled();
    expect(server.handshakes).toHaveLength(1);
    expect(client.status).toBe('idle');
  });

  it('10c. refresh trả false → onAuthFailed 1 lần, offline, không kết nối lại', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client, refreshToken, onAuthFailed } = createTestClient(server);
    refreshToken.mockResolvedValue(false);
    client.connect();
    await waitForStatus(client, 'connected');

    server.revoke('token-1');
    server.kickAll();
    await waitForStatus(client, 'offline');

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(server.handshakes).toHaveLength(1);
  });

  it('10d. disconnect() trong lúc refresh đang chờ, refresh xong trả true → không kết nối lại, idle', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server);
    const refreshCalled = deferred<undefined>();
    const refreshResult = deferred<boolean>();
    refreshToken.mockImplementation(() => {
      setToken('token-2');
      refreshCalled.resolve(undefined);
      return refreshResult.promise;
    });
    client.connect();
    await waitForStatus(client, 'connected');

    server.revoke('token-1');
    server.kickAll();
    await refreshCalled.promise;
    client.disconnect();
    expect(client.status).toBe('idle');
    refreshResult.resolve(true);
    // Khoảng lặng: refresh xong không được kéo client kết nối lại.
    await sleepReal(QUIET_WINDOW_MS);

    expect(server.handshakes).toHaveLength(1);
    expect(client.status).toBe('idle');
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(onAuthFailed).not.toHaveBeenCalled();
  });

  it('M01. connect() trong lúc refresh (sau io server disconnect) đang chờ → không có handshake thừa; handshake sau refresh mang token mới', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const { client, refreshToken, setToken } = createTestClient(server);
    const refreshCalled = deferred<undefined>();
    const refreshResult = deferred<boolean>();
    refreshToken.mockImplementation(() => {
      refreshCalled.resolve(undefined);
      return refreshResult.promise;
    });
    client.connect();
    await waitForStatus(client, 'connected');

    server.revoke('token-1');
    server.kickAll();
    await refreshCalled.promise;
    // Khác R12: status lúc này là `reconnecting` (không phải `connecting`) và socket đã bị huỷ.
    expect(client.status).toBe('reconnecting');
    client.connect();
    // Khoảng lặng: handshake thừa bằng token cũ (nếu có) phải xuất hiện trong khoảng này.
    await sleepReal(QUIET_WINDOW_MS);
    expect(server.handshakes).toHaveLength(1);

    setToken('token-2');
    refreshResult.resolve(true);

    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-2', accepted: true });
    await waitForStatus(client, 'connected');
    expect(server.handshakes).toHaveLength(2);
    expect(refreshToken).toHaveBeenCalledTimes(1);
  });

  /*
   * R16: khác 10d ở chỗ disconnect() chạy NGAY TRONG lúc client báo `reconnecting`, trước khi
   * client kịp yêu cầu refresh. Yêu cầu refresh tới sau đó không được kéo client đã dừng kết nối
   * lại (refresh `true`) hay báo lỗi auth (refresh `false`).
   */
  for (const refreshed of [true, false]) {
    it(`R16. listener gọi disconnect() khi thấy reconnecting, refresh trả ${String(refreshed)} → idle, không kết nối lại, không onAuthFailed`, async () => {
      const server = await startServer({ tokens: ['token-1', 'token-2'] });
      const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server);
      refreshToken.mockImplementation(() => {
        if (refreshed) setToken('token-2');
        return Promise.resolve(refreshed);
      });
      client.connect();
      await waitForStatus(client, 'connected');
      let stopRequested = false;
      client.onStatusChange((status) => {
        if (status === 'reconnecting' && !stopRequested) {
          stopRequested = true;
          client.disconnect();
        }
      });

      server.revoke('token-1');
      server.kickAll();
      await server.waitForDisconnects(1);
      // Khoảng lặng: refresh (nếu có) đã xong; handshake lại hay offline phải xảy ra trong khoảng này.
      await sleepReal(QUIET_WINDOW_MS);

      expect(stopRequested).toBe(true);
      expect(client.status).toBe('idle');
      expect(server.handshakes).toHaveLength(1);
      expect(onAuthFailed).not.toHaveBeenCalled();
    });
  }
});

/** Refresh trả `true` và lần lượt đặt các token trong `tokens` làm token mới. */
function refreshInto(
  tokens: string[],
  setToken: (token: string | null) => void,
): () => Promise<boolean> {
  const queue = [...tokens];
  return () => {
    const next = queue.shift();
    if (next === undefined) return Promise.resolve(false);
    setToken(next);
    return Promise.resolve(true);
  };
}

/** Đủ lớn để không kết nối nào trong test được coi là ổn định (D-051). */
const NEVER_STABLE_MS = 60_000;

type OverlappingRefresh = TestClient & {
  server: TestServer;
  socket: Socket;
  refreshResult: Deferred<boolean>;
};

/**
 * Chuẩn bị cho R3a/R3b: kết nối bằng token-1, server ngắt vì token hết hạn → refresh bắt đầu và
 * đang chờ (refreshToken lần 1), rồi người dùng disconnect(). Test tự gọi connect() kế tiếp.
 * Kết nối không bao giờ "ổn định" nên bộ đếm lỗi auth chỉ về 0 nhờ connect() (D-051 mục 3).
 */
async function startOverlappingRefresh(): Promise<OverlappingRefresh> {
  const server = await startServer({ tokens: ['token-1', 'token-2', 'token-3'] });
  const spy = createIoSpy();
  const testClient = createTestClient(server, {
    overrides: { stableConnectionMs: NEVER_STABLE_MS },
    ioFactory: spy.factory,
  });
  const socket = spy.sockets[0];
  if (!socket) throw new Error('client chưa tạo socket');
  const refreshCalled = deferred<undefined>();
  const refreshResult = deferred<boolean>();
  testClient.refreshToken.mockImplementation(() => {
    refreshCalled.resolve(undefined);
    return refreshResult.promise;
  });

  testClient.client.connect();
  await waitForStatus(testClient.client, 'connected');
  server.revoke('token-1');
  server.kickAll();
  await refreshCalled.promise;
  testClient.client.disconnect();
  return { ...testClient, server, socket, refreshResult };
}

/**
 * Kết thúc chung của R3a/R3b. Sau lời từ chối cũ: kết nối lại đúng một lần bằng token mới,
 * refreshToken vẫn 1 lần. Rồi kiểm tra bộ đếm: lời từ chối cũ không được cộng, nên lần lỗi auth
 * kế tiếp (kết nối chưa ổn định) vẫn được refresh, không onAuthFailed. Nếu lời từ chối cũ đã cộng
 * 1 thì lần này chạm 2 và client đăng xuất oan.
 */
async function expectConnectedWithNewTokenAndCounterUntouched(
  ctx: OverlappingRefresh,
): Promise<void> {
  const { server, client, refreshToken, onAuthFailed, setToken } = ctx;
  expect(await server.waitForHandshake(3)).toEqual({ token: 'token-2', accepted: true });
  await waitForStatus(client, 'connected');
  expect(server.handshakes).toHaveLength(3);
  expect(refreshToken).toHaveBeenCalledTimes(1);
  expect(onAuthFailed).not.toHaveBeenCalled();

  refreshToken.mockImplementation(refreshInto(['token-3'], setToken));
  server.revoke('token-2');
  server.kickAll();
  expect(await server.waitForHandshake(4)).toEqual({ token: 'token-3', accepted: true });
  await waitForStatus(client, 'connected');
  expect(refreshToken).toHaveBeenCalledTimes(2);
  expect(onAuthFailed).not.toHaveBeenCalled();
}

describe('chính sách refresh (D-051)', () => {
  it('R1. bão refresh: server ngắt ngay sau mỗi handshake → refreshToken tối đa 1 lần, onAuthFailed 1 lần, offline', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2', 'token-3'] });
    server.setKickOnConnect(true);
    const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server, {
      overrides: { stableConnectionMs: NEVER_STABLE_MS },
    });
    refreshToken.mockImplementation(refreshInto(['token-2', 'token-3'], setToken));

    client.connect();
    await waitForStatus(client, 'offline');
    const handshakesAtOffline = server.handshakes.length;
    // Khoảng lặng: không được refresh hay handshake thêm sau khi đã offline.
    await sleepReal(QUIET_WINDOW_MS);

    expect(refreshToken.mock.calls.length).toBeLessThanOrEqual(1);
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(client.status).toBe('offline');
    expect(server.handshakes).toHaveLength(handshakesAtOffline);
  });

  it('R2. kết nối ổn định quá stableConnectionMs rồi bị ngắt → được refresh lại', async () => {
    const STABLE_MS = 50;
    const server = await startServer({ tokens: ['token-1', 'token-2', 'token-3'] });
    const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server, {
      overrides: { stableConnectionMs: STABLE_MS },
    });
    refreshToken.mockImplementation(refreshInto(['token-2', 'token-3'], setToken));
    client.connect();
    await waitForStatus(client, 'connected');

    server.revoke('token-1');
    server.kickAll();
    await server.waitForConnections(2);
    await waitForStatus(client, 'connected');
    expect(refreshToken).toHaveBeenCalledTimes(1);

    // Thời gian cố định là kịch bản: giữ kết nối lâu hơn stableConnectionMs để nó ổn định.
    await sleepReal(STABLE_MS * 3);
    server.revoke('token-2');
    server.kickAll();

    expect(await server.waitForHandshake(3)).toEqual({ token: 'token-3', accepted: true });
    await waitForStatus(client, 'connected');
    expect(refreshToken).toHaveBeenCalledTimes(2);
    expect(onAuthFailed).not.toHaveBeenCalled();
  });

  it('N05/N06/N27. server ngắt ngay sau mỗi kết nối, refresh chờ lâu hơn stableConnectionMs → refreshToken đúng 1 lần, onAuthFailed, offline', async () => {
    const STABLE_MS = 30;
    const server = await startServer({ tokens: ['token-1', 'token-2', 'token-3'] });
    server.setKickOnConnect(true);
    const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server, {
      overrides: { stableConnectionMs: STABLE_MS },
    });
    const refreshCalled = deferred<undefined>();
    const refreshResult = deferred<boolean>();
    refreshToken.mockImplementationOnce(() => {
      refreshCalled.resolve(undefined);
      return refreshResult.promise;
    });
    // Lượt refresh thứ hai (nếu có, tức là sai) cũng thành công, để client tiếp tục vòng lặp.
    refreshToken.mockImplementation(refreshInto(['token-3'], setToken));

    client.connect();
    await refreshCalled.promise;
    // Thời gian cố định là kịch bản: refresh chờ lâu hơn stableConnectionMs. Kết nối đã mất từ lúc
    // server ngắt, nên hẹn giờ "ổn định" phải đã bị huỷ (D-051 mục 4) và không được đặt bộ đếm về 0.
    await sleepReal(STABLE_MS * 3);
    setToken('token-2');
    refreshResult.resolve(true);

    await waitForStatus(client, 'offline');
    // Khoảng lặng: không được refresh hay handshake thêm sau khi đã offline.
    await sleepReal(QUIET_WINDOW_MS);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(client.status).toBe('offline');
    expect(server.handshakes).toEqual([
      { token: 'token-1', accepted: true },
      { token: 'token-2', accepted: true },
    ]);
  });

  /*
   * R3a/R3b (X7): refresh đang chờ thì người dùng disconnect() rồi connect(); handshake mới đọc
   * token cũ nên bị từ chối. Hai test ép hai thứ tự có thể có giữa lời từ chối đó (phía client) và
   * lúc refresh resolve. Cả hai thứ tự phải cho cùng kết quả (D-051 mục 1 và 5).
   */
  it('R3a. client nhận lời từ chối của handshake token cũ TRƯỚC khi refresh resolve → refreshToken 1 lần, kết nối bằng token mới, bộ đếm không bị cộng', async () => {
    const ctx = await startOverlappingRefresh();
    const rejected = nextConnectError(ctx.socket);
    ctx.client.connect();

    // Thứ tự ép: client đã xử lý lời từ chối, refresh vẫn đang chờ.
    expect((await rejected).message).toBe('UNAUTHORIZED');
    expect(ctx.server.handshakes).toEqual([
      { token: 'token-1', accepted: true },
      { token: 'token-1', accepted: false },
    ]);
    expect(ctx.refreshToken).toHaveBeenCalledTimes(1);

    ctx.setToken('token-2');
    ctx.refreshResult.resolve(true);

    await expectConnectedWithNewTokenAndCounterUntouched(ctx);
  });

  it('R3b. refresh resolve TRƯỚC khi client nhận lời từ chối của handshake token cũ → refreshToken 1 lần, kết nối bằng token mới, bộ đếm không bị cộng', async () => {
    const ctx = await startOverlappingRefresh();
    const release = ctx.server.holdHandshakes();
    ctx.client.connect();
    // Handshake đã tới server, tức client đã đọc token cũ; lời từ chối đang bị giữ.
    expect(await ctx.server.waitForHandshake(2)).toEqual({ token: 'token-1', accepted: false });

    ctx.setToken('token-2');
    ctx.refreshResult.resolve(true);
    // Thứ tự ép: refresh resolve xong hẳn bên trong client rồi mới thả lời từ chối.
    await ctx.refreshResult.promise;
    await drainMicrotasks();
    expect(ctx.server.handshakes).toHaveLength(2);

    const rejected = nextConnectError(ctx.socket);
    release();
    expect((await rejected).message).toBe('UNAUTHORIZED');

    await expectConnectedWithNewTokenAndCounterUntouched(ctx);
  });

  it('R4. X10: refresh xong → mạng rớt (connect_error không phải UNAUTHORIZED) → token bị thu hồi → UNAUTHORIZED → refresh lại, không onAuthFailed', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2', 'token-3'] });
    const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server, {
      overrides: { stableConnectionMs: NEVER_STABLE_MS },
    });
    refreshToken.mockImplementation(refreshInto(['token-2', 'token-3'], setToken));
    client.connect();
    await waitForStatus(client, 'connected');

    server.revoke('token-1');
    server.kickAll();
    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-2', accepted: true });
    await waitForStatus(client, 'connected');
    expect(refreshToken).toHaveBeenCalledTimes(1);

    // Lỗi mạng chen giữa. Kết nối chưa ổn định (NEVER_STABLE_MS), nên bộ đếm lỗi auth chỉ về 0
    // nhờ `connect_error` không phải UNAUTHORIZED (D-051 mục 3, ý 2). `attempt` lên 2 nghĩa là lần
    // thử 1 đã thất bại, tức client đã nhận ít nhất một `connect_error` như vậy.
    await server.stop();
    await waitForStatus(client, 'reconnecting', (attempt) => attempt >= 2);
    server.revoke('token-2');
    await server.restart();

    expect(await server.waitForHandshake(3)).toEqual({ token: 'token-2', accepted: false });
    expect(await server.waitForHandshake(4)).toEqual({ token: 'token-3', accepted: true });
    await waitForStatus(client, 'connected');
    expect(refreshToken).toHaveBeenCalledTimes(2);
    expect(onAuthFailed).not.toHaveBeenCalled();
  });

  it('R12. connect() trong lúc refresh đang chờ → không có handshake thừa; handshake sau refresh mang token mới', async () => {
    const server = await startServer({ tokens: ['token-2'] });
    const { client, refreshToken, setToken } = createTestClient(server);
    const refreshCalled = deferred<undefined>();
    const refreshResult = deferred<boolean>();
    refreshToken.mockImplementation(() => {
      refreshCalled.resolve(undefined);
      return refreshResult.promise;
    });

    client.connect();
    await refreshCalled.promise;
    client.connect();
    client.connect();
    // Khoảng lặng: handshake thừa (nếu có) phải xuất hiện trong khoảng này.
    await sleepReal(QUIET_WINDOW_MS);
    expect(server.handshakes).toEqual([{ token: 'token-1', accepted: false }]);

    setToken('token-2');
    refreshResult.resolve(true);

    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-2', accepted: true });
    await waitForStatus(client, 'connected');
    expect(server.handshakes).toHaveLength(2);
    expect(refreshToken).toHaveBeenCalledTimes(1);
  });

  it('R13. sau onAuthFailed, đăng nhập lại (token mới) rồi connect() → connected', async () => {
    const server = await startServer({ tokens: [] });
    const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server);
    refreshToken.mockResolvedValue(false);
    client.connect();
    await waitForStatus(client, 'offline');
    expect(onAuthFailed).toHaveBeenCalledTimes(1);

    // App đăng nhập lại: có token mới hợp lệ.
    server.accept('token-moi');
    setToken('token-moi');
    client.connect();

    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-moi', accepted: true });
    await waitForStatus(client, 'connected');
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
  });
});

/**
 * F2 (review T09): lỗi do code app ném ra (`onAuthFailed`, `refreshToken`) phải tới
 * `onListenerError`, không lọt ra thành `unhandledRejection` / `uncaughtException`; client vẫn đi
 * đúng đường dừng. `refreshToken` lỗi (reject hoặc ném đồng bộ) vẫn coi như `false` (D-051).
 *
 * `captureProcessErrors()` thay tạm listener của Vitest cho hai sự kiện đó trong lúc test chạy, để
 * test tự kiểm "không có lỗi lọt ra". Test chờ một trong hai kết cục: `onAuthFailed` được gọi, hoặc
 * có lỗi lọt ra (khi đó client có thể không bao giờ tới `onAuthFailed`).
 */
describe('F2. lỗi của onAuthFailed / refreshToken tới onListenerError', () => {
  function setup(server: TestServer) {
    const onListenerError = vi.fn<(error: unknown) => void>();
    const test = createTestClient(server, { overrides: { onListenerError } });
    const outcome = deferred<'onAuthFailed' | 'lỗi lọt ra'>();
    const processErrors = captureProcessErrors(() => {
      outcome.resolve('lỗi lọt ra');
    });
    /** Chờ kết cục, rồi thêm 2 lượt macrotask để `unhandledRejection` (nếu có) kịp phát. */
    const settled = async (): Promise<void> => {
      await withTimeout(outcome.promise, 'onAuthFailed hoặc lỗi lọt ra');
      await drainMicrotasks();
      await drainMicrotasks();
    };
    return { ...test, onListenerError, outcome, processErrors, settled };
  }

  it('F2a. onAuthFailed ném lỗi → không unhandled rejection; onListenerError nhận đúng lỗi đó; client vẫn dừng (offline)', async () => {
    const server = await startServer({ tokens: [] });
    const { client, refreshToken, onAuthFailed, onListenerError, outcome, processErrors, settled } =
      setup(server);
    const boom = new Error('onAuthFailed hỏng');
    refreshToken.mockResolvedValue(false);
    onAuthFailed.mockImplementation(() => {
      outcome.resolve('onAuthFailed');
      throw boom;
    });

    client.connect();
    await settled();

    expect(processErrors.errors).toEqual([]);
    expect(onListenerError).toHaveBeenCalledTimes(1);
    expect(onListenerError).toHaveBeenCalledWith(boom);
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(client.status).toBe('offline');
    expect(server.handshakes).toHaveLength(1);
  });

  /**
   * Sau khi lỗi của app đã được bắt (F2a, F2b), client ở trạng thái đã dừng như mọi lần
   * onAuthFailed: đăng nhập lại (token hợp lệ) rồi connect() phải chạy bình thường (D-052 vòng 2).
   */
  async function reconnectsAfterAuthFailed(
    server: TestServer,
    test: ReturnType<typeof setup>,
  ): Promise<void> {
    const { client, setToken, onAuthFailed, onListenerError, processErrors } = test;
    server.accept('token-2');
    setToken('token-2');
    client.connect();
    await waitForStatus(client, 'connected');
    // Mốc: ack của một chat:send, mọi việc client làm trước đó đã tới server.
    await drainMicrotasks();
    const ack = await client.emitWithAck('chat:send', {
      conversationId: 'conv_1',
      text: 'mốc',
      clientId: 'marker-1',
    });
    expect(ack.ok).toBe(true);
    await drainMicrotasks();

    expect(server.handshakes).toEqual([
      { token: 'token-1', accepted: false },
      { token: 'token-2', accepted: true },
    ]);
    expect(client.status).toBe('connected');
    expect(processErrors.errors).toEqual([]);
    expect(onListenerError).toHaveBeenCalledTimes(1);
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
  }

  it('F2d. sau F2a (onAuthFailed ném lỗi): đăng nhập lại rồi connect() → connected, đúng 1 handshake mới, không lỗi nào lọt ra', async () => {
    const server = await startServer({ tokens: [] });
    const test = setup(server);
    const boom = new Error('onAuthFailed hỏng');
    test.refreshToken.mockResolvedValue(false);
    test.onAuthFailed.mockImplementation(() => {
      test.outcome.resolve('onAuthFailed');
      throw boom;
    });
    test.client.connect();
    await test.settled();
    expect(test.onListenerError).toHaveBeenCalledWith(boom);
    expect(test.client.status).toBe('offline');

    await reconnectsAfterAuthFailed(server, test);
  });

  it('F2e. sau F2b (refreshToken reject): đăng nhập lại rồi connect() → connected, đúng 1 handshake mới, không lỗi nào lọt ra', async () => {
    const server = await startServer({ tokens: [] });
    const test = setup(server);
    const boom = new Error('refresh hỏng (reject)');
    test.refreshToken.mockRejectedValue(boom);
    test.onAuthFailed.mockImplementation(() => {
      test.outcome.resolve('onAuthFailed');
    });
    test.client.connect();
    await test.settled();
    expect(test.onListenerError).toHaveBeenCalledWith(boom);
    expect(test.client.status).toBe('offline');

    await reconnectsAfterAuthFailed(server, test);
    expect(test.refreshToken).toHaveBeenCalledTimes(1);
  });

  it('F2b. refreshToken reject → onListenerError nhận lỗi; coi như false: onAuthFailed 1 lần, offline', async () => {
    const server = await startServer({ tokens: [] });
    const { client, refreshToken, onAuthFailed, onListenerError, outcome, processErrors, settled } =
      setup(server);
    const boom = new Error('refresh hỏng (reject)');
    refreshToken.mockRejectedValue(boom);
    onAuthFailed.mockImplementation(() => {
      outcome.resolve('onAuthFailed');
    });

    client.connect();
    await settled();

    expect(processErrors.errors).toEqual([]);
    expect(onListenerError).toHaveBeenCalledTimes(1);
    expect(onListenerError).toHaveBeenCalledWith(boom);
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(client.status).toBe('offline');
    expect(refreshToken).toHaveBeenCalledTimes(1);
  });

  it('F2c. refreshToken ném đồng bộ → như F2b: onListenerError nhận lỗi, onAuthFailed 1 lần, offline, không lỗi lọt ra', async () => {
    const server = await startServer({ tokens: [] });
    const { client, refreshToken, onAuthFailed, onListenerError, outcome, processErrors, settled } =
      setup(server);
    const boom = new Error('refresh hỏng (ném đồng bộ)');
    refreshToken.mockImplementation(() => {
      throw boom;
    });
    onAuthFailed.mockImplementation(() => {
      outcome.resolve('onAuthFailed');
    });

    client.connect();
    await settled();

    expect(processErrors.errors).toEqual([]);
    expect(onListenerError).toHaveBeenCalledTimes(1);
    expect(onListenerError).toHaveBeenCalledWith(boom);
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(client.status).toBe('offline');
    expect(refreshToken).toHaveBeenCalledTimes(1);
  });
});
