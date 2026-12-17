/**
 * T10 – Online/offline của trình duyệt, `simulateOffline()`, tab ẩn/hiện, refresh `'unavailable'`
 * (D-051 mục 6, D-052).
 *
 * Trình duyệt giả: `installFakeBrowser()` (gọi TRƯỚC khi tạo client). Mọi bước chờ là chờ sự kiện
 * (handshake, kết nối, `sync:since`, ack của một `chat:send` "mốc", lần gọi `refreshToken`).
 * `sleepReal(QUIET_WINDOW_MS)` chỉ dùng để chứng minh một việc KHÔNG xảy ra (CLAUDE.md). Mốc
 * thời gian của kịch bản (10 s của simulateOffline, 30 s của visibility) dùng fake timers.
 */
import type { Order, ServerEnvelope } from '@shoppulse/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RealtimeClient } from '../src';
import {
  QUIET_WINDOW_MS,
  cleanup,
  createTestClient,
  startServer,
  type TestClient,
} from './helpers/client';
import { installFakeBrowser } from './helpers/browser';
import { chatSendPayload, envelope, makeOrder } from './helpers/fixtures';
import type { TestServer } from './helpers/test-server';
import {
  createProbe,
  deferred,
  drainMicrotasks,
  recordStatuses,
  sleepReal,
  waitForStatus,
} from './helpers/wait';

afterEach(cleanup);

const B = 1_900_000_000_000;

/**
 * Backoff 10 s: lâu hơn hẳn WAIT_MS (3 s) của helper. Kết nối lại mà đi qua backoff của Socket.IO
 * thì test hết giờ, nên thấy handshake trong 3 s nghĩa là client kết nối lại NGAY.
 */
const SLOW_RECONNECTION = { delayMs: 10_000, maxDelayMs: 10_000, randomization: 0 } as const;

function order(seq: number, version = 2): ServerEnvelope<Order> {
  return envelope(makeOrder({ version }), seq);
}

/** Gửi một `chat:send` mốc và chờ ack: mọi gói tin client gửi trước đó đã tới server. */
async function marker(client: RealtimeClient, id: string): Promise<void> {
  await drainMicrotasks();
  const result = await client.emitWithAck('chat:send', chatSendPayload({ clientId: id }));
  expect(result.ok).toBe(true);
}

/** Client `connected`, handler `order:updated` đã nhận e1 (seq B + 1). */
async function connectedWithFirstEvent(
  server: TestServer,
  overrides: Parameters<typeof createTestClient>[1] = {},
) {
  const test: TestClient = createTestClient(server, {
    ...overrides,
    overrides: { batchWindowMs: 0, ...overrides.overrides },
  });
  const probe = createProbe<ServerEnvelope<Order>>('order:updated');
  test.client.on('order:updated', probe.handler);
  test.client.connect();
  await waitForStatus(test.client, 'connected');
  const e1 = order(B + 1);
  server.emitToAll('order:updated', e1);
  expect(await probe.nthCall(1)).toEqual(e1);
  return { ...test, probe, e1 };
}

/** `refreshToken` ghi lại mỗi lần được gọi để chờ theo sự kiện; trả `result()` lúc được gọi. */
function trackRefresh(test: TestClient, result: () => Promise<boolean | 'unavailable'>) {
  const calls = createProbe<undefined>('refreshToken');
  test.refreshToken.mockImplementation(() => {
    calls.handler(undefined);
    return result();
  });
  return calls;
}

describe('4. online/offline của trình duyệt', () => {
  it('10. offline → status offline ngay (không chờ ping timeout); online → kết nối lại ngay, không chờ backoff, rồi sync', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const { client, e1 } = await connectedWithFirstEvent(server, {
      overrides: { reconnection: SLOW_RECONNECTION },
    });
    const statuses = recordStatuses(client);

    browser.goOffline();
    expect(client.status).toBe('offline');
    expect(statuses).toEqual([['offline', 0]]);
    // Chủ động đóng socket, không đợi ping timeout.
    await server.waitForDisconnects(1);

    browser.goOnline();
    expect((await server.waitForHandshake(2)).accepted).toBe(true);
    await waitForStatus(client, 'connected');
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: e1.seq, token: 'token-1' });
    expect(statuses.at(-1)).toEqual(['connected', 0]);
  });

  it('10b. online reset backoff: đang reconnecting chờ 10 s → offline → online → handshake ngay', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const { client, e1 } = await connectedWithFirstEvent(server, {
      overrides: { reconnection: SLOW_RECONNECTION },
    });

    await server.stop();
    await waitForStatus(client, 'reconnecting');
    browser.goOffline();
    expect(client.status).toBe('offline');

    await server.restart();
    browser.goOnline();
    expect((await server.waitForHandshake(2)).accepted).toBe(true);
    await waitForStatus(client, 'connected');
    expect(client.attempt).toBe(0);
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: e1.seq, token: 'token-1' });
  });

  it('O1. offline/online 3 lần: không đụng stop() – handler on() vẫn nhận đúng 1 lần, lastSeq giữ qua mỗi lần, không refresh, không onAuthFailed', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const { client, probe, refreshToken, onAuthFailed, e1 } = await connectedWithFirstEvent(server);
    const sent = [e1];

    for (let i = 1; i <= 3; i += 1) {
      browser.goOffline();
      expect(client.status).toBe('offline');
      browser.goOnline();
      await server.waitForConnections(i + 1);
      await waitForStatus(client, 'connected');
      const next = order(B + 1 + i, 2 + i);
      sent.push(next);
      server.emitToAll('order:updated', next);
      await probe.nthCall(i + 1);
    }

    await marker(client, 'marker-1');
    expect(probe.calls).toEqual(sent);
    // Mỗi lần nối lại xin bù từ seq cuối đã nhận: offline không đặt lastSeq về 0.
    expect(server.syncSinces.map((s) => s.lastSeq)).toEqual([B + 1, B + 2, B + 3]);
    expect(refreshToken).not.toHaveBeenCalled();
    expect(onAuthFailed).not.toHaveBeenCalled();
  });

  /**
   * Quy tắc chung của O2 và U-b (D-052): khi `online` tới, client kết nối bằng token HIỆN CÓ
   * (`getToken()`), không refresh trước; chỉ refresh khi server từ chối (`UNAUTHORIZED` ở
   * handshake hoặc `io server disconnect`).
   * - O2: refresh đã xong (token-2 còn hạn) → handshake token-2 được nhận, không refresh thêm.
   * - U-b: refresh trước đó `'unavailable'` (token-1 đã hết hạn) → handshake token-1 bị từ chối →
   *   refresh → handshake token-2 → connected.
   */
  it('O2. offline trong lúc refresh đang chờ, refresh trả true → không handshake khi còn offline; online → kết nối bằng token hiện có (token-2), không refresh thêm', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const test = createTestClient(server);
    const { client, onAuthFailed, setToken } = test;
    const pending = deferred<boolean>();
    const refreshCalls = trackRefresh(test, () => pending.promise);
    client.connect();
    await waitForStatus(client, 'connected');

    server.revoke('token-1');
    server.kickAll();
    await refreshCalls.nthCall(1);
    expect(client.status).toBe('reconnecting');

    browser.goOffline();
    expect(client.status).toBe('offline');
    setToken('token-2');
    pending.resolve(true);
    await drainMicrotasks();
    // Khoảng lặng: chứng minh client KHÔNG handshake khi trình duyệt còn offline. Ở trình duyệt
    // thật handshake đó lỗi mạng và Manager tự thử lại, status nhảy về `reconnecting`.
    await sleepReal(QUIET_WINDOW_MS);
    expect(server.handshakes).toHaveLength(1);
    expect(client.status).toBe('offline');

    browser.goOnline();
    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-2', accepted: true });
    await waitForStatus(client, 'connected');
    expect(test.refreshToken).toHaveBeenCalledTimes(1);
    expect(onAuthFailed).not.toHaveBeenCalled();
  });

  it('O3. offline lúc idle: vẫn idle, onStatusChange không được gọi, không kết nối (gồm O4 cũ); online KHÔNG kết nối lại sau disconnect() hay sau onAuthFailed', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const { client, refreshToken, onAuthFailed } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');

    // Đối chứng: đang kết nối thì offline/online có tác dụng.
    browser.goOffline();
    expect(client.status).toBe('offline');
    browser.goOnline();
    await server.waitForConnections(2);
    await waitForStatus(client, 'connected');

    client.disconnect();
    const statuses = recordStatuses(client);
    // O4 cũ: `offline` lúc idle → (1) status vẫn idle, (2) onStatusChange không được gọi,
    // (3) không có lần kết nối nào.
    browser.goOffline();
    expect(client.status).toBe('idle');
    expect(statuses).toEqual([]);
    // Khoảng lặng: chứng minh KHÔNG có handshake/kết nối nào sau `offline` lúc idle.
    await sleepReal(QUIET_WINDOW_MS);
    expect(statuses).toEqual([]);
    expect(server.handshakes).toHaveLength(2);

    browser.goOnline();
    // Khoảng lặng: chứng minh `online` cũng KHÔNG kết nối lại sau disconnect().
    await sleepReal(QUIET_WINDOW_MS);
    expect(statuses).toEqual([]);
    expect(client.status).toBe('idle');
    expect(server.handshakes).toHaveLength(2);

    client.connect();
    await waitForStatus(client, 'connected');
    refreshToken.mockResolvedValue(false);
    server.revoke('token-1');
    server.kickAll();
    await waitForStatus(client, 'offline');
    expect(onAuthFailed).toHaveBeenCalledTimes(1);

    browser.goOffline();
    browser.goOnline();
    // Khoảng lặng: chứng minh KHÔNG kết nối lại sau khi phiên đã hết.
    await sleepReal(QUIET_WINDOW_MS);
    expect(server.handshakes).toHaveLength(3);
    expect(client.status).toBe('offline');
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
  });
});

describe('5. simulateOffline (fake timers)', () => {
  it('11. simulateOffline(10_000) → reconnecting; chưa kết nối ở 9 999 ms; ở 10 000 ms → connected + sync; handler vẫn còn', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { client, probe, refreshToken, onAuthFailed, e1 } = await connectedWithFirstEvent(server);
    const statuses = recordStatuses(client);

    expect(client.simulateOffline(10_000)).toBe(true);
    expect(client.status).toBe('reconnecting');
    await server.waitForDisconnects(1);

    await vi.advanceTimersByTimeAsync(9_999);
    // Khoảng lặng thật: chứng minh chưa có handshake nào trước mốc 10 s.
    await sleepReal(QUIET_WINDOW_MS);
    expect(server.handshakes).toHaveLength(1);
    expect(client.status).toBe('reconnecting');

    await vi.advanceTimersByTimeAsync(1);
    expect((await server.waitForHandshake(2)).accepted).toBe(true);
    await waitForStatus(client, 'connected');
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: e1.seq, token: 'token-1' });
    expect(statuses[0]).toEqual(['reconnecting', 0]);
    expect(statuses.at(-1)).toEqual(['connected', 0]);

    const e2 = order(B + 2, 3);
    server.emitToAll('order:updated', e2);
    await probe.nthCall(2);
    expect(probe.calls).toEqual([e1, e2]);
    expect(refreshToken).not.toHaveBeenCalled();
    expect(onAuthFailed).not.toHaveBeenCalled();
  });

  it('S2. disconnect() trong lúc simulateOffline đang chờ → idle, hết ms cũng không kết nối lại', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { client } = await connectedWithFirstEvent(server);

    expect(client.simulateOffline(10_000)).toBe(true);
    client.disconnect();
    expect(client.status).toBe('idle');

    await vi.advanceTimersByTimeAsync(10_000);
    // Khoảng lặng: chứng minh hẹn giờ kết nối lại đã bị huỷ.
    await sleepReal(QUIET_WINDOW_MS);
    expect(server.handshakes).toHaveLength(1);
    expect(client.status).toBe('idle');
  });

  it('S3. trả false và không làm gì khi chưa connected, hoặc khi NODE_ENV=production mà không có enableDemoTools', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const server = await startServer({ tokens: ['token-1'] });
    const plain = createTestClient(server, { overrides: { batchWindowMs: 0 } });
    const demo = createTestClient(server, {
      overrides: { batchWindowMs: 0, enableDemoTools: true },
    });

    expect(demo.client.simulateOffline(50)).toBe(false);
    expect(demo.client.status).toBe('idle');

    plain.client.connect();
    demo.client.connect();
    await waitForStatus(plain.client, 'connected');
    await waitForStatus(demo.client, 'connected');

    expect(plain.client.simulateOffline(50)).toBe(false);
    expect(plain.client.status).toBe('connected');
    await marker(plain.client, 'marker-plain');

    // 50 ms là một phần của kịch bản (độ dài "mất mạng" giả lập); test chờ sự kiện kết nối lại.
    expect(demo.client.simulateOffline(50)).toBe(true);
    expect(demo.client.status).toBe('reconnecting');
    await server.waitForConnections(3);
    await waitForStatus(demo.client, 'connected');
  });
});

describe('2. tab ẩn rồi hiện lại (fake timers: setTimeout, Date, performance)', () => {
  /** Fake cả `Date` lẫn `performance`: client đo thời gian ẩn bằng cách nào cũng theo đồng hồ giả. */
  function useFakeClock(): void {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  }

  it('Y3. ẩn đúng 30 000 ms → không sync; ẩn 30 001 ms → sync:since với lastSeq', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    useFakeClock();
    const { client, e1 } = await connectedWithFirstEvent(server);

    browser.hide();
    await vi.advanceTimersByTimeAsync(30_000);
    browser.show();
    await marker(client, 'marker-1');
    expect(server.syncSinces).toEqual([]);

    browser.hide();
    await vi.advanceTimersByTimeAsync(30_001);
    browser.show();
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: e1.seq, token: 'token-1' });
    await marker(client, 'marker-2');
    expect(server.syncSinces).toHaveLength(1);
  });

  it('Y3b. hiện lại khi đang offline → không sync (lần kết nối lại sẽ sync); hiện lại khi sync đang chờ → không gửi thêm', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    useFakeClock();
    // Ack sync bị giữ suốt test: ackTimeoutMs lớn hơn tổng thời gian tua (60 s), để sync không kết
    // thúc vì ACK_TIMEOUT giữa chừng (khi đó gửi sync mới lúc hiện lại là đúng).
    const { client, e1 } = await connectedWithFirstEvent(server, {
      overrides: { ackTimeoutMs: 120_000 },
    });
    const release = server.holdSyncReplies();

    browser.hide();
    await vi.advanceTimersByTimeAsync(30_001);
    browser.goOffline();
    browser.show();
    browser.goOnline();
    await waitForStatus(client, 'connected');
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: e1.seq, token: 'token-1' });

    // Sync của lần nối lại còn chờ ack.
    browser.hide();
    await vi.advanceTimersByTimeAsync(30_001);
    browser.show();
    await marker(client, 'marker-1');
    expect(server.syncSinces).toHaveLength(1);
    release();
  });
});

describe("6. refresh trả 'unavailable' (D-051 mục 6)", () => {
  it("U-a. 'unavailable' → offline, không onAuthFailed, không tự thử lại", async () => {
    installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const { client, refreshToken, onAuthFailed } = await connectedWithFirstEvent(server);
    refreshToken.mockResolvedValue('unavailable');

    server.revoke('token-1');
    server.kickAll();
    await waitForStatus(client, 'offline');
    // Khoảng lặng: chứng minh không có onAuthFailed muộn và không có handshake tự thử lại.
    await sleepReal(QUIET_WINDOW_MS);
    expect(onAuthFailed).not.toHaveBeenCalled();
    expect(client.status).toBe('offline');
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(server.handshakes).toHaveLength(1);
  });

  it("U-b. sau 'unavailable', online → kết nối bằng token hiện có (hết hạn) → bị từ chối → refresh → connected bằng token mới; sync giữ lastSeq", async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const { client, refreshToken, onAuthFailed, setToken, e1 } =
      await connectedWithFirstEvent(server);
    refreshToken.mockResolvedValue('unavailable');
    server.revoke('token-1');
    server.kickAll();
    await waitForStatus(client, 'offline');
    expect(onAuthFailed).not.toHaveBeenCalled();

    server.accept('token-2');
    refreshToken.mockImplementation(() => {
      setToken('token-2');
      return Promise.resolve(true);
    });
    browser.goOnline();
    await waitForStatus(client, 'connected');

    // Quy tắc của O2/U-b: online kết nối bằng token hiện có, chỉ refresh khi bị từ chối.
    expect(server.handshakes).toEqual([
      { token: 'token-1', accepted: true },
      { token: 'token-1', accepted: false },
      { token: 'token-2', accepted: true },
    ]);
    expect(refreshToken).toHaveBeenCalledTimes(2);
    expect(onAuthFailed).not.toHaveBeenCalled();
    // Không phải đường dừng: lastSeq còn nguyên, lần nối lại vẫn xin bù.
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: e1.seq, token: 'token-2' });
  });

  it("U-c. 'unavailable' lặp lại nhiều lần không bao giờ dẫn tới onAuthFailed; lần refresh được sau đó vẫn kết nối", async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const test = createTestClient(server);
    const { client, onAuthFailed, setToken } = test;
    let next: () => Promise<boolean | 'unavailable'> = () => Promise.resolve('unavailable');
    const refreshCalls = trackRefresh(test, () => next());
    client.connect();
    await waitForStatus(client, 'connected');

    server.revoke('token-1');
    server.kickAll();
    await refreshCalls.nthCall(1);
    await drainMicrotasks();
    await waitForStatus(client, 'offline');
    expect(onAuthFailed).not.toHaveBeenCalled();

    for (let n = 2; n <= 4; n += 1) {
      browser.goOnline();
      await refreshCalls.nthCall(n);
      // Cùng quy tắc với O2/U-b: kết nối bằng token hiện có trước, bị từ chối mới refresh.
      expect(server.handshakes).toHaveLength(n);
      expect(server.handshakes.at(-1)).toEqual({ token: 'token-1', accepted: false });
      await drainMicrotasks();
      await waitForStatus(client, 'offline');
      expect(onAuthFailed).not.toHaveBeenCalled();
    }

    server.accept('token-2');
    next = () => {
      setToken('token-2');
      return Promise.resolve(true);
    };
    browser.goOnline();
    await refreshCalls.nthCall(5);
    await waitForStatus(client, 'connected');
    expect(server.handshakes.slice(-2)).toEqual([
      { token: 'token-1', accepted: false },
      { token: 'token-2', accepted: true },
    ]);
    expect(onAuthFailed).not.toHaveBeenCalled();
  });
});
