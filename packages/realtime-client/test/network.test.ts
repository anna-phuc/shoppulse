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
import { installFakeBrowser, type FakeBrowser } from './helpers/browser';
import { chatSendPayload, envelope, makeOrder } from './helpers/fixtures';
import { createIoSpy } from './helpers/io-spy';
import type { TestServer } from './helpers/test-server';
import {
  createProbe,
  deferred,
  drainMicrotasks,
  nextConnectError,
  recordStatuses,
  sleepReal,
  waitForStatus,
  withTimeout,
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
    // M52: `online` báo `connecting` (cùng đường với connect() từ `offline`, README), không
    // phải `reconnecting`.
    expect(client.status).toBe('connecting');
    expect(statuses).toEqual([
      ['offline', 0],
      ['connecting', 0],
    ]);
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

  it('M39a. online khi đang connected mà không có offline trước → status không đổi, không handshake mới', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = await connectedWithFirstEvent(server);
    const statuses = recordStatuses(client);

    browser.goOnline();
    expect(client.status).toBe('connected');
    expect(statuses).toEqual([]);
    await marker(client, 'marker-1');
    expect(server.handshakes).toHaveLength(1);
    expect(statuses).toEqual([]);
  });

  /**
   * `offline` vì lỗi auth (`onAuthFailed`) đã có ở O3; ở đó `stop()` gỡ luôn listener nên `online`
   * không tới client. Ca dưới đây listener vẫn gắn: chỉ cờ lý do `offline` chặn được kết nối lại.
   */
  it('M39b. offline vì server từ chối handshake (lỗi không phải auth) → online KHÔNG kết nối lại', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const { client, refreshToken, onAuthFailed } = await connectedWithFirstEvent(server);

    server.setHandshakeError('SERVER_BUSY');
    await server.stop();
    await waitForStatus(client, 'reconnecting');
    await server.restart();
    await waitForStatus(client, 'offline');
    expect(server.handshakes).toEqual([
      { token: 'token-1', accepted: true },
      { token: 'token-1', accepted: false },
    ]);
    const statuses = recordStatuses(client);

    browser.goOnline();
    // Khoảng lặng: chứng minh `online` KHÔNG mở handshake nào.
    await sleepReal(QUIET_WINDOW_MS);
    expect(statuses).toEqual([]);
    expect(client.status).toBe('offline');
    expect(server.handshakes).toHaveLength(2);
    expect(refreshToken).not.toHaveBeenCalled();
    expect(onAuthFailed).not.toHaveBeenCalled();
  });

  it('M37. mọi đường dừng gỡ listener window/document: sau disconnect() và sau onAuthFailed còn 0 listener', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const { client, refreshToken, onAuthFailed } = createTestClient(server);
    expect(browser.listenerCount()).toEqual({ window: 0, document: 0 });

    client.connect();
    await waitForStatus(client, 'connected');
    // Đối chứng: đang chạy thì có listener (online/offline trên window, visibilitychange trên document).
    expect(browser.listenerCount().window).toBeGreaterThan(0);
    expect(browser.listenerCount().document).toBeGreaterThan(0);

    client.disconnect();
    expect(browser.listenerCount()).toEqual({ window: 0, document: 0 });

    client.connect();
    await waitForStatus(client, 'connected');
    expect(browser.listenerCount().window).toBeGreaterThan(0);
    expect(browser.listenerCount().document).toBeGreaterThan(0);

    refreshToken.mockResolvedValue(false);
    server.revoke('token-1');
    server.kickAll();
    await waitForStatus(client, 'offline');
    expect(onAuthFailed).toHaveBeenCalledTimes(1);
    expect(browser.listenerCount()).toEqual({ window: 0, document: 0 });
  });
});

/**
 * Lỗi thật #1 (review T10 vòng 2): `online` tới khi refresh còn chờ.
 *
 * Bối cảnh chung: đang `connected` (đã nhận e1), server ngắt (`io server disconnect`), refresh
 * treo; trình duyệt offline rồi online lại TRONG LÚC refresh còn chờ. Câu trả lời của mọi
 * handshake từ lúc `online` bị server giữ, để lời từ chối token cũ (nếu client có gửi) chỉ tới
 * client SAU khi refresh đã resolve (đúng thứ tự reviewer tái hiện).
 *
 * Kỳ vọng chung: `online` lúc refresh còn chờ KHÔNG mở handshake bằng token cũ; kết quả refresh
 * quyết định bước sau (`true` → kết nối bằng token mới; `'unavailable'` → `offline`, chờ `online`;
 * `false` → `onAuthFailed` một lần, socket ngắt hẳn).
 */
describe('O2b. online tới khi refresh còn chờ (lỗi thật #1)', () => {
  async function onlineWhileRefreshPending(
    server: TestServer,
    browser: FakeBrowser,
    { revokeOldToken }: { revokeOldToken: boolean },
  ) {
    const test = await connectedWithFirstEvent(server);
    const pending = deferred<boolean | 'unavailable'>();
    // Lượt refresh đầu treo tới khi test resolve `pending`; các lượt sau (nếu có) gọi `later()`.
    let later: () => Promise<boolean | 'unavailable'> = () => Promise.resolve('unavailable');
    let calls = 0;
    const refreshCalls = trackRefresh(test, () => {
      calls += 1;
      return calls === 1 ? pending.promise : later();
    });

    if (revokeOldToken) server.revoke('token-1');
    server.kickAll();
    await refreshCalls.nthCall(1);
    browser.goOffline();
    expect(test.client.status).toBe('offline');
    const release = server.holdHandshakes();
    browser.goOnline();
    // D-052 vòng 2: mạng đã có, client tự đi tiếp khi refresh xong → báo `connecting` (không
    // `reconnecting`, không giữ `offline`).
    expect(test.client.status).toBe('connecting');
    // Khoảng lặng: refresh còn chờ thì `online` không được mở handshake (token hiện có là token cũ).
    // Nếu client có mở, handshake đó tới server trong khoảng này và câu trả lời bị giữ.
    await sleepReal(QUIET_WINDOW_MS);
    return {
      ...test,
      pending,
      release,
      setLater: (next: () => Promise<boolean | 'unavailable'>) => {
        later = next;
      },
    };
  }

  /** Chờ một trong hai kết cục: `connected`, hoặc `onAuthFailed` được gọi. */
  function waitForOutcome(test: TestClient): Promise<'connected' | 'onAuthFailed'> {
    let off: (() => void) | undefined;
    const outcome = new Promise<'connected' | 'onAuthFailed'>((resolve) => {
      off = test.client.onStatusChange((status) => {
        if (status === 'connected') resolve('connected');
      });
      test.onAuthFailed.mockImplementation(() => {
        resolve('onAuthFailed');
      });
    });
    return withTimeout(outcome, 'connected hoặc onAuthFailed').finally(() => off?.());
  }

  it('O2b. refresh trả true, lời từ chối token cũ (nếu có) tới sau → không onAuthFailed; connected bằng token-2; sau online chỉ 1 handshake mới (token-2)', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const test = await onlineWhileRefreshPending(server, browser, { revokeOldToken: true });
    const outcome = waitForOutcome(test);

    test.setToken('token-2');
    test.pending.resolve(true);
    await drainMicrotasks();
    test.release();
    await outcome;

    expect(test.onAuthFailed).not.toHaveBeenCalled();
    expect(test.client.status).toBe('connected');
    expect(server.handshakes).toEqual([
      { token: 'token-1', accepted: true },
      { token: 'token-2', accepted: true },
    ]);
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: test.e1.seq, token: 'token-2' });
    expect(test.refreshToken).toHaveBeenCalledTimes(1);
  });

  it("O2b-u. refresh trả 'unavailable' → offline (không kẹt connecting), không handshake/refresh thêm, không onAuthFailed; online sau đó kết nối lại được", async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const test = await onlineWhileRefreshPending(server, browser, { revokeOldToken: true });

    test.pending.resolve('unavailable');
    await drainMicrotasks();
    test.release();
    // Khoảng lặng: chứng minh không còn handshake hay lượt refresh nào sau 'unavailable'.
    await sleepReal(QUIET_WINDOW_MS);
    expect(test.client.status).toBe('offline');
    expect(test.onAuthFailed).not.toHaveBeenCalled();
    expect(server.handshakes).toEqual([{ token: 'token-1', accepted: true }]);
    expect(test.refreshToken).toHaveBeenCalledTimes(1);

    // Như U-b: online kết nối bằng token hiện có (token-1, bị từ chối) → refresh → token-2.
    test.setLater(() => {
      test.setToken('token-2');
      return Promise.resolve(true);
    });
    browser.goOnline();
    await waitForStatus(test.client, 'connected');
    expect(server.handshakes).toEqual([
      { token: 'token-1', accepted: true },
      { token: 'token-1', accepted: false },
      { token: 'token-2', accepted: true },
    ]);
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: test.e1.seq, token: 'token-2' });
    expect(test.onAuthFailed).not.toHaveBeenCalled();
  });

  it('O2b-f. refresh trả false (token cũ đã bị thu hồi) → onAuthFailed đúng 1 lần, không handshake/refresh thêm, offline', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const test = await onlineWhileRefreshPending(server, browser, { revokeOldToken: true });

    test.pending.resolve(false);
    await drainMicrotasks();
    test.release();
    // Khoảng lặng: chứng minh không có lời từ chối muộn nào dẫn tới onAuthFailed lần hai.
    await sleepReal(QUIET_WINDOW_MS);
    expect(test.onAuthFailed).toHaveBeenCalledTimes(1);
    expect(test.client.status).toBe('offline');
    expect(server.handshakes).toEqual([{ token: 'token-1', accepted: true }]);
    expect(test.refreshToken).toHaveBeenCalledTimes(1);
  });

  /**
   * Server vẫn nhận token-1 (ngắt vì lý do khác, refresh vẫn trả false): nếu `online` đã mở
   * handshake, nó được nhận SAU onAuthFailed và client sống lại dưới phiên đã kết thúc.
   */
  it('O2b-f2. refresh trả false (server vẫn nhận token cũ) → onAuthFailed 1 lần; socket ngắt hẳn: không connected, handler không nhận tin sau đó', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const test = await onlineWhileRefreshPending(server, browser, { revokeOldToken: false });
    const statuses = recordStatuses(test.client);

    test.pending.resolve(false);
    await drainMicrotasks();
    test.release();
    // Khoảng lặng: chứng minh client không kết nối lại sau onAuthFailed.
    await sleepReal(QUIET_WINDOW_MS);
    expect(test.onAuthFailed).toHaveBeenCalledTimes(1);
    expect(test.client.status).toBe('offline');
    expect(statuses.at(-1)).toEqual(['offline', 0]);
    expect(server.handshakes).toEqual([{ token: 'token-1', accepted: true }]);

    server.emitToAll('order:updated', order(B + 2, 3));
    // Khoảng lặng: chứng minh handler KHÔNG nhận tin nào sau khi phiên đã hết.
    await sleepReal(QUIET_WINDOW_MS);
    expect(test.probe.calls).toEqual([test.e1]);
  });

  /**
   * Ca còn handshake mở lúc failAuth() dù đã có guard của `online`: connect() công khai lúc refresh
   * còn chờ mà status là `offline` (trình duyệt offline) không bị chặn, nên mở handshake bằng token
   * hiện có. Refresh trả `false` trước khi server trả lời handshake đó → failAuth() phải ngắt hẳn
   * socket; câu trả lời "nhận" tới sau không được làm client sống lại dưới phiên đã hết.
   */
  it('O2b-f3. connect() lúc refresh chờ (status offline) mở handshake; refresh trả false trước khi server trả lời → onAuthFailed 1 lần; handshake được nhận sau đó không làm client connected', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const test = await connectedWithFirstEvent(server);
    const pending = deferred<boolean | 'unavailable'>();
    const refreshCalls = trackRefresh(test, () => pending.promise);
    // Server ngắt (token-1 vẫn hợp lệ) → refresh treo.
    server.kickAll();
    await refreshCalls.nthCall(1);
    browser.goOffline();
    expect(test.client.status).toBe('offline');

    const release = server.holdHandshakes();
    test.client.connect();
    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-1', accepted: true });
    const statuses = recordStatuses(test.client);

    pending.resolve(false);
    await drainMicrotasks();
    expect(test.onAuthFailed).toHaveBeenCalledTimes(1);
    release();
    // Khoảng lặng: chứng minh câu trả lời "nhận" tới muộn không làm client kết nối lại.
    await sleepReal(QUIET_WINDOW_MS);
    expect(test.client.status).toBe('offline');
    expect(statuses.at(-1)).toEqual(['offline', 0]);
    expect(test.onAuthFailed).toHaveBeenCalledTimes(1);

    server.emitToAll('order:updated', order(B + 2, 3));
    // Khoảng lặng: chứng minh handler KHÔNG nhận tin nào sau khi phiên đã hết.
    await sleepReal(QUIET_WINDOW_MS);
    expect(test.probe.calls).toEqual([test.e1]);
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

  it('M36. trình duyệt offline trong lúc simulateOffline chờ → huỷ hẹn giờ: hết 10 s không handshake, vẫn offline; online → connected + sync', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { client, e1 } = await connectedWithFirstEvent(server);

    expect(client.simulateOffline(10_000)).toBe(true);
    await server.waitForDisconnects(1);
    browser.goOffline();
    expect(client.status).toBe('offline');

    await vi.advanceTimersByTimeAsync(10_000);
    // Khoảng lặng: chứng minh hẹn giờ của simulateOffline không mở handshake khi trình duyệt offline.
    await sleepReal(QUIET_WINDOW_MS);
    expect(server.handshakes).toHaveLength(1);
    expect(client.status).toBe('offline');

    browser.goOnline();
    expect((await server.waitForHandshake(2)).accepted).toBe(true);
    await waitForStatus(client, 'connected');
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: e1.seq, token: 'token-1' });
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

  it('M28. tab đang ẩn ngay lúc connect() (mở ở nền) → thời gian ẩn tính từ lúc connect(); hiện lại sau 30 001 ms → sync:since', async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    useFakeClock();
    browser.hide();
    const { client, e1 } = await connectedWithFirstEvent(server);

    await vi.advanceTimersByTimeAsync(30_001);
    browser.show();
    await marker(client, 'marker-1');
    expect(server.syncSinces).toEqual([{ lastSeq: e1.seq, token: 'token-1' }]);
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

  /**
   * Bộ đếm lỗi auth không được âm (D-051 mục 6, "chặn dưới 0"): connect() đặt bộ đếm về 0 trong
   * lúc lượt refresh còn chờ; lượt đó trả 'unavailable' thì hoàn lại thành 0, không phải -1. Nếu
   * thành -1, client phải refresh vô ích thêm một lượt nữa mới chịu onAuthFailed.
   */
  it("M30. connect() lúc refresh chờ (bộ đếm về 0), lời từ chối dùng chung lượt đó, lượt đó 'unavailable' → sau đó refresh vô ích: onAuthFailed ở lượt thứ 2 (refreshToken tổng 2 lần)", async () => {
    const browser = installFakeBrowser();
    const server = await startServer({ tokens: ['token-1'] });
    const spy = createIoSpy();
    const test = createTestClient(server, { ioFactory: spy.factory });
    const { client, onAuthFailed } = test;
    const pending = deferred<boolean | 'unavailable'>();
    let next: () => Promise<boolean | 'unavailable'> = () => pending.promise;
    const refreshCalls = trackRefresh(test, () => next());
    const authFailed = createProbe<undefined>('onAuthFailed');
    onAuthFailed.mockImplementation(() => {
      authFailed.handler(undefined);
    });
    client.connect();
    await waitForStatus(client, 'connected');

    // Lượt 1 bắt đầu (bộ đếm 1) và treo.
    server.revoke('token-1');
    server.kickAll();
    await refreshCalls.nthCall(1);
    browser.goOffline();
    expect(client.status).toBe('offline');

    // Người dùng bấm kết nối: bộ đếm về 0 (D-051 mục 3); handshake token-1 bị từ chối trong lúc
    // lượt 1 còn chờ → dùng chung lượt đó (mục 5a), không cộng.
    const socket = spy.sockets[0];
    if (!socket) throw new Error('client chưa tạo socket');
    const rejected = nextConnectError(socket);
    client.connect();
    expect((await rejected).message).toBe('UNAUTHORIZED');
    expect(refreshCalls.calls).toHaveLength(1);

    pending.resolve('unavailable');
    await waitForStatus(client, 'offline');
    expect(onAuthFailed).not.toHaveBeenCalled();

    // Từ giờ refresh "thành công" nhưng vô ích: token-1 vẫn bị thu hồi.
    next = () => Promise.resolve(true);
    browser.goOnline();
    await authFailed.nthCall(1);
    // Lượt mới thứ 1: refreshToken lần 2; lượt mới thứ 2: chạm giới hạn → onAuthFailed, không refresh.
    expect(test.refreshToken).toHaveBeenCalledTimes(2);
    expect(server.handshakes).toEqual([
      { token: 'token-1', accepted: true },
      { token: 'token-1', accepted: false },
      { token: 'token-1', accepted: false },
      { token: 'token-1', accepted: false },
    ]);
    expect(client.status).toBe('offline');
  });
});
