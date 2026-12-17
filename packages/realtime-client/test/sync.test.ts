/**
 * T10 – `lastSeq`, đồng bộ bù `sync:since`, giữ tin trong lúc sync, mọi đường dừng (D-052).
 *
 * Phần lớn test đặt `batchWindowMs: 0` để chỉ kiểm logic sync, không phụ thuộc cửa sổ batch
 * (batch có test riêng ở batcher.test.ts). Mọi bước chờ là chờ sự kiện: handshake, `sync:since`
 * phía server, ack của một `chat:send` "mốc", hoặc socket thô nhận tin.
 *
 * "Mốc": server xử lý gói tin của một socket theo đúng thứ tự gửi. Client gửi một `chat:send` và
 * nhận ack của nó thì mọi gói tin client gửi TRƯỚC đó (kể cả `sync:since`) đã tới server. Nhờ vậy
 * kiểm được "không có `sync:since`" mà không cần chờ theo thời gian.
 */
import type {
  KpiSnapshot,
  Message,
  Order,
  ServerEnvelope,
  SyncedEvent,
} from '@shoppulse/shared-types';
import { LIMITS } from '@shoppulse/shared-types';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RealtimeClient, RealtimeClientOptions } from '../src';
import { cleanup, createTestClient, startServer, type TestClient } from './helpers/client';
import {
  chatSendPayload,
  envelope,
  makeKpi,
  makeMessage,
  makeOrder,
  synced,
} from './helpers/fixtures';
import { createIoSpy } from './helpers/io-spy';
import type { TestServer } from './helpers/test-server';
import { createProbe, drainMicrotasks, waitForStatus } from './helpers/wait';

afterEach(cleanup);

/** Seq mốc cho các test cần thứ tự seq cụ thể (lớn hơn seq tự tăng của fixtures). */
const B = 1_800_000_000_000;

function order(seq: number, version = 2): ServerEnvelope<Order> {
  return envelope(makeOrder({ version }), seq);
}

/** Server tắt rồi bật lại: client rớt (`transport close`) và Socket.IO tự kết nối lại. */
async function dropAndReconnect(server: TestServer, client: RealtimeClient): Promise<void> {
  await server.stop();
  await waitForStatus(client, 'reconnecting');
  await server.restart();
  await waitForStatus(client, 'connected');
}

/** Gửi một `chat:send` mốc và chờ ack: mọi gói tin client gửi trước đó đã tới server. */
async function marker(client: RealtimeClient, id: string): Promise<void> {
  // Để mọi việc client làm sau một `.then` (nếu có) kịp gửi trước mốc.
  await drainMicrotasks();
  const result = await client.emitWithAck('chat:send', chatSendPayload({ clientId: id }));
  expect(result.ok).toBe(true);
}

/**
 * Handler ghi `event:seq` vào một nhật ký chung để kiểm thứ tự giữa nhiều sự kiện; chờ được lần
 * ghi thứ n (`nthCall`). Không chờ bằng vi.waitUntil: nó thăm dò theo thời gian và tự tua fake timers.
 */
function trackOrder(client: RealtimeClient) {
  const log = createProbe<string>('nhật ký handler');
  client.on('order:updated', (env) => {
    log.handler(`order:${String(env.seq)}`);
  });
  client.on('kpi:tick', (env) => {
    log.handler(`kpi:${String(env.seq)}`);
  });
  client.on('chat:message', (env) => {
    log.handler(`chat:${String(env.seq)}`);
  });
  return log;
}

function rawSocket(sockets: Socket[]): Socket {
  const socket = sockets[0];
  if (!socket) throw new Error('client chưa tạo socket');
  return socket;
}

/** Đếm sự kiện server → client mà socket thô đã nhận (trước khi client xử lý xong). */
function rawEvents(sockets: Socket[]) {
  const raw = createProbe<string>('socket thô nhận sự kiện');
  rawSocket(sockets).onAny((event: string) => {
    raw.handler(event);
  });
  return raw;
}

/** Client đã `connected`, có handler `order:updated` và đã nhận `e1` (seq B + 1). */
async function connectedWithFirstEvent(
  server: TestServer,
  options: Parameters<typeof createTestClient>[1] = {},
): Promise<
  TestClient & {
    probe: ReturnType<typeof createProbe<ServerEnvelope<Order>>>;
    e1: ServerEnvelope<Order>;
  }
> {
  const test = createTestClient(server, {
    ...options,
    overrides: { batchWindowMs: 0, ...options.overrides },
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

describe('1. lastSeq', () => {
  it('5. envelope trùng seq hoặc seq nhỏ hơn bị bỏ; lastSeq = seq lớn nhất đã nhận', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server, { overrides: { batchWindowMs: 0 } });
    expect(client.lastSeq).toBe(0);
    const probe = createProbe<ServerEnvelope<Order>>('order:updated');
    client.on('order:updated', probe.handler);
    client.connect();
    await waitForStatus(client, 'connected');

    const e5 = order(B + 5, 2);
    const e3 = order(B + 3, 9);
    const e6 = order(B + 6, 3);
    server.emitToAll('order:updated', e5);
    server.emitToAll('order:updated', e5);
    server.emitToAll('order:updated', e3);
    server.emitToAll('order:updated', e6);

    // Server gửi theo thứ tự: handler nhận e6 nghĩa là các bản trùng đã được xử lý (và bỏ).
    expect(await probe.nthCall(2)).toEqual(e6);
    expect(probe.calls).toEqual([e5, e6]);
    expect(client.lastSeq).toBe(B + 6);
  });
});

describe('2. sync:since', () => {
  it('9. lần kết nối đầu tiên không gửi sync:since; lần kết nối lại gửi đúng 1 lần', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client, e1 } = await connectedWithFirstEvent(server);

    await marker(client, 'marker-1');
    expect(server.syncSinces).toEqual([]);

    // Đối chứng: kết nối lại thì có sync, đúng 1 lần.
    await dropAndReconnect(server, client);
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: e1.seq, token: 'token-1' });
    await marker(client, 'marker-2');
    expect(server.syncSinces).toHaveLength(1);
  });

  it('6. reconnect → sync:since mang đúng lastSeq; sự kiện sync phát lại đúng handler, theo thứ tự seq', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server, { overrides: { batchWindowMs: 0 } });
    const log = trackOrder(client);
    const resync = vi.fn<() => void>();
    client.onResyncRequired(resync);
    const chat = createProbe<ServerEnvelope<Message>>('chat:message');
    client.on('chat:message', chat.handler);
    client.connect();
    await waitForStatus(client, 'connected');
    const e1 = order(B + 1);
    server.emitToAll('order:updated', e1);
    await log.nthCall(1);

    const e2 = order(B + 2, 3);
    const m3 = envelope(makeMessage(), B + 3);
    const e4 = order(B + 4, 4);
    // Cố ý trả lộn thứ tự: client phải phát lại theo seq.
    server.setSyncReply(() => ({
      ok: true,
      data: {
        events: [
          synced('order:updated', e4),
          synced('order:updated', e2),
          synced('chat:message', m3),
        ],
      },
    }));

    await dropAndReconnect(server, client);
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: B + 1, token: 'token-1' });
    expect(await chat.nthCall(1)).toEqual(m3);
    await log.nthCall(4);

    expect(log.calls).toEqual([
      `order:${String(B + 1)}`,
      `order:${String(B + 2)}`,
      `chat:${String(B + 3)}`,
      `order:${String(B + 4)}`,
    ]);
    expect(client.lastSeq).toBe(B + 4);
    expect(resync).not.toHaveBeenCalled();
  });

  it('8. sync trả resync: true → gọi các callback onResyncRequired', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server, { overrides: { batchWindowMs: 0 } });
    const first = createProbe<undefined>('onResyncRequired A');
    const second = createProbe<undefined>('onResyncRequired B');
    client.onResyncRequired(() => first.handler(undefined));
    client.onResyncRequired(() => second.handler(undefined));
    client.connect();
    await waitForStatus(client, 'connected');
    server.emitToAll('order:updated', order(B + 1));

    server.setSyncReply(() => ({ ok: true, data: { resync: true } }));
    await dropAndReconnect(server, client);
    await server.waitForSyncSinces(1);

    await first.nthCall(1);
    await second.nthCall(1);
  });

  it('Y1. kết nối lại đi qua refresh (io server disconnect, D-051) → sync:since chạy SAU, trên kết nối dùng token mới', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const { client, refreshToken, setToken, e1 } = await connectedWithFirstEvent(server);
    refreshToken.mockImplementation(() => {
      setToken('token-2');
      return Promise.resolve(true);
    });

    server.revoke('token-1');
    server.kickAll();
    await server.waitForConnections(2);
    await waitForStatus(client, 'connected');

    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: e1.seq, token: 'token-2' });
    await marker(client, 'marker-1');
    expect(server.syncSinces).toHaveLength(1);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(server.handshakes.map((h) => h.token)).toEqual(['token-1', 'token-2']);
  });

  it('Y1b. kết nối lại bị UNAUTHORIZED rồi refresh → sync:since chạy sau khi refresh, mang token mới', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client, refreshToken, setToken, e1 } = await connectedWithFirstEvent(server);
    refreshToken.mockImplementation(() => {
      setToken('token-2');
      return Promise.resolve(true);
    });

    await server.stop();
    await waitForStatus(client, 'reconnecting');
    server.revoke('token-1');
    server.accept('token-2');
    await server.restart();
    await waitForStatus(client, 'connected');

    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: e1.seq, token: 'token-2' });
    await marker(client, 'marker-1');
    expect(server.syncSinces).toHaveLength(1);
    expect(refreshToken).toHaveBeenCalledTimes(1);
  });
});

describe('2. tin realtime trong lúc sync:since chờ ack', () => {
  /**
   * Client đã nhận e1, đang chờ ack của `sync:since` (server giữ ack). Trả hàm thả ack và probe
   * đếm sự kiện socket thô nhận (đã có 1: e1).
   */
  async function syncPending(server: TestServer, overrides: Partial<RealtimeClientOptions> = {}) {
    const spy = createIoSpy();
    const test = await connectedWithFirstEvent(server, { ioFactory: spy.factory, overrides });
    const raw = rawEvents(spy.sockets);
    const release = server.holdSyncReplies();
    await dropAndReconnect(server, test.client);
    expect(await server.waitForSyncSinces(1)).toEqual({ lastSeq: B + 1, token: 'token-1' });
    return { ...test, raw, release };
  }

  it('7. tin đến lúc sync đang chờ được giữ lại (lastSeq không tăng), xả SAU kết quả sync, đúng thứ tự seq', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    server.setSyncReply(() => ({
      ok: true,
      data: {
        events: [
          synced('order:updated', order(B + 2, 3)),
          synced('order:updated', order(B + 3, 4)),
        ],
      },
    }));
    const { client, probe, raw, release, e1 } = await syncPending(server);

    const e4 = order(B + 4, 5);
    const e5 = order(B + 5, 6);
    server.emitToAll('order:updated', e4);
    server.emitToAll('order:updated', e5);
    await raw.nthCall(2);

    expect(probe.calls).toEqual([e1]);
    expect(client.lastSeq).toBe(B + 1);

    release();
    await probe.nthCall(5);
    expect(probe.calls.map((e) => e.seq)).toEqual([B + 1, B + 2, B + 3, B + 4, B + 5]);
    expect(client.lastSeq).toBe(B + 5);
  });

  it('7b. tin vừa đến realtime vừa nằm trong kết quả sync → giao đúng 1 lần', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const e2 = order(B + 2, 3);
    const e3 = order(B + 3, 4);
    server.setSyncReply(() => ({
      ok: true,
      data: { events: [synced('order:updated', e2), synced('order:updated', e3)] },
    }));
    const { probe, raw, release } = await syncPending(server);

    const e4 = order(B + 4, 5);
    server.emitToAll('order:updated', e3);
    server.emitToAll('order:updated', e4);
    await raw.nthCall(2);
    release();
    await probe.nthCall(4);

    // Tin mốc sau cùng: mọi bản trùng (nếu có) đã tới handler trước nó.
    const e5 = order(B + 5, 6);
    server.emitToAll('order:updated', e5);
    await probe.nthCall(5);
    expect(probe.calls.map((e) => e.seq)).toEqual([B + 1, B + 2, B + 3, B + 4, B + 5]);
  });

  it('7c. tin tức thời (D-027, không có trong kết quả sync) đến lúc sync chờ, seq xen giữa → không bị bỏ, giao theo seq', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const e2 = order(B + 2, 3);
    const e4 = order(B + 4, 4);
    server.setSyncReply(() => ({
      ok: true,
      data: { events: [synced('order:updated', e2), synced('order:updated', e4)] },
    }));
    const spy = createIoSpy();
    const { client } = createTestClient(server, {
      ioFactory: spy.factory,
      overrides: { batchWindowMs: 0 },
    });
    const log = trackOrder(client);
    const kpi = createProbe<ServerEnvelope<KpiSnapshot>>('kpi:tick');
    client.on('kpi:tick', kpi.handler);
    client.connect();
    await waitForStatus(client, 'connected');
    server.emitToAll('order:updated', order(B + 1));
    await log.nthCall(1);
    const raw = rawEvents(spy.sockets);
    const release = server.holdSyncReplies();
    await dropAndReconnect(server, client);
    await server.waitForSyncSinces(1);

    const k3 = envelope(makeKpi(), B + 3);
    server.emitToAll('kpi:tick', k3);
    server.emitToAll('order:updated', e4);
    await raw.nthCall(2);
    release();

    expect(await kpi.nthCall(1)).toEqual(k3);
    await log.nthCall(4);
    // Tin mốc sau cùng để chắc không còn bản trùng nào tới sau.
    server.emitToAll('order:updated', order(B + 5, 6));
    await log.nthCall(5);
    expect(log.calls).toEqual([
      `order:${String(B + 1)}`,
      `order:${String(B + 2)}`,
      `kpi:${String(B + 3)}`,
      `order:${String(B + 4)}`,
      `order:${String(B + 5)}`,
    ]);
  });

  it('Y2. mất kết nối khi sync đang chờ → không onResyncRequired; tin giữ lại không mất; lần sync sau vẫn mang lastSeq cũ', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client, probe, raw, release, e1 } = await syncPending(server);
    const resync = vi.fn<() => void>();
    client.onResyncRequired(resync);

    const e3 = order(B + 3, 4);
    server.emitToAll('order:updated', e3);
    await raw.nthCall(1);

    await server.stop();
    await waitForStatus(client, 'reconnecting');
    // Ack đang giữ thuộc socket đã chết: thả để server trở lại ack ngay cho kết nối sau.
    release();
    expect(probe.calls).toEqual([e1]);

    const e2 = order(B + 2, 3);
    server.setSyncReply(() => ({
      ok: true,
      data: { events: [synced('order:updated', e2), synced('order:updated', e3)] },
    }));
    await server.restart();
    await waitForStatus(client, 'connected');

    expect(await server.waitForSyncSinces(2)).toEqual({ lastSeq: e1.seq, token: 'token-1' });
    await probe.nthCall(3);
    const e4 = order(B + 4, 5);
    server.emitToAll('order:updated', e4);
    await probe.nthCall(4);
    expect(probe.calls.map((e) => e.seq)).toEqual([B + 1, B + 2, B + 3, B + 4]);
    expect(resync).not.toHaveBeenCalled();
  });

  it('Y4. ack sync lỗi (ok: false) → onResyncRequired rồi xả tin đang giữ', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    server.setSyncReply(() => ({ ok: false, error: { code: 'INTERNAL', message: 'lỗi server' } }));
    const { client, probe, raw, release, e1 } = await syncPending(server);
    const resyncAt: number[] = [];
    client.onResyncRequired(() => resyncAt.push(probe.calls.length));

    const e2 = order(B + 2, 3);
    server.emitToAll('order:updated', e2);
    await raw.nthCall(1);
    release();

    await probe.nthCall(2);
    expect(probe.calls).toEqual([e1, e2]);
    // onResyncRequired được gọi TRƯỚC khi tin đang giữ tới handler.
    expect(resyncAt).toEqual([1]);
  });

  it('B7b. callback onResyncRequired ném lỗi → lỗi tới onListenerError; callback khác vẫn được gọi; tin đang giữ vẫn được xả đúng thứ tự seq', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    server.setSyncReply(() => ({ ok: true, data: { resync: true } }));
    const onListenerError = vi.fn<(error: unknown) => void>();
    const { client, probe, raw, release } = await syncPending(server, { onListenerError });
    const boom = new Error('onResyncRequired hỏng');
    client.onResyncRequired(() => {
      throw boom;
    });
    const other = createProbe<undefined>('onResyncRequired thứ hai');
    client.onResyncRequired(() => {
      other.handler(undefined);
    });

    server.emitToAll('order:updated', order(B + 2, 3));
    server.emitToAll('order:updated', order(B + 3, 4));
    await raw.nthCall(2);
    release();

    await other.nthCall(1);
    await probe.nthCall(3);
    expect(probe.calls.map((e) => e.seq)).toEqual([B + 1, B + 2, B + 3]);
    expect(onListenerError).toHaveBeenCalledTimes(1);
    expect(onListenerError).toHaveBeenCalledWith(boom);
  });

  it('Y4b (Q3). ack sync hết giờ khi vẫn kết nối (ackTimeoutMs = 200, fake timers) → onResyncRequired, SAU đó xả tin đang giữ theo seq', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const spy = createIoSpy();
    const ACK_MS = 200;
    const { client, refreshToken, setToken, probe, e1 } = await connectedWithFirstEvent(server, {
      ioFactory: spy.factory,
      overrides: { ackTimeoutMs: ACK_MS },
    });
    const raw = rawEvents(spy.sockets);
    // Số tin handler đã nhận lúc onResyncRequired được gọi: kiểm "resync trước, xả sau".
    const resyncAt: number[] = [];
    const resync = createProbe<undefined>('onResyncRequired');
    client.onResyncRequired(() => {
      resyncAt.push(probe.calls.length);
      resync.handler(undefined);
    });
    // Kết nối lại qua refresh: không cần hẹn giờ backoff của Socket.IO (đang bị fake).
    refreshToken.mockImplementation(() => {
      setToken('token-2');
      return Promise.resolve(true);
    });
    server.holdSyncReplies();
    server.kickAll();
    await server.waitForConnections(2);
    await waitForStatus(client, 'connected');
    await server.waitForSyncSinces(1);

    const e2 = order(B + 2, 3);
    const e3 = order(B + 3, 4);
    server.emitToAll('order:updated', e2);
    server.emitToAll('order:updated', e3);
    await raw.nthCall(2);

    await vi.advanceTimersByTimeAsync(ACK_MS - 1);
    await drainMicrotasks();
    expect(resync.calls).toEqual([]);
    expect(probe.calls).toEqual([e1]);

    await vi.advanceTimersByTimeAsync(1);
    await resync.nthCall(1);
    await probe.nthCall(3);
    expect(probe.calls.map((e) => e.seq)).toEqual([B + 1, B + 2, B + 3]);
    expect(resyncAt).toEqual([1]);
    expect(client.status).toBe('connected');
  });
});

describe('mọi đường dừng: lastSeq về 0, bỏ tin còn sót, lần kết nối sau là lần đầu (D-052)', () => {
  it('D1. disconnect() khi sync đang chờ và có tin đang giữ → lastSeq 0; connect() lại không sync, tin cũ không tới handler', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const e2 = order(B + 2, 3);
    server.setSyncReply(() => ({ ok: true, data: { events: [synced('order:updated', e2)] } }));
    const spy = createIoSpy();
    const { client, probe, e1 } = await connectedWithFirstEvent(server, { ioFactory: spy.factory });
    const raw = rawEvents(spy.sockets);
    const release = server.holdSyncReplies();
    await dropAndReconnect(server, client);
    await server.waitForSyncSinces(1);
    server.emitToAll('order:updated', order(B + 3, 4));
    await raw.nthCall(1);

    client.disconnect();
    expect(client.lastSeq).toBe(0);
    release();

    client.connect();
    await waitForStatus(client, 'connected');
    await marker(client, 'marker-1');
    expect(server.syncSinces).toHaveLength(1);

    const e9 = order(B + 9, 9);
    server.emitToAll('order:updated', e9);
    await probe.nthCall(2);
    expect(probe.calls).toEqual([e1, e9]);
    expect(client.lastSeq).toBe(B + 9);
  });

  it('D1b (M19). như D1, rồi connect() bằng token-2 chưa nhận tin nào; kết nối lại (kickAll) → sync trả [] → handler không nhận tin đang giữ của phiên trước', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const e2 = order(B + 2, 3);
    server.setSyncReply(() => ({ ok: true, data: { events: [synced('order:updated', e2)] } }));
    const spy = createIoSpy();
    const { client, probe, refreshToken, setToken, e1 } = await connectedWithFirstEvent(server, {
      ioFactory: spy.factory,
    });
    const raw = rawEvents(spy.sockets);
    const release = server.holdSyncReplies();
    await dropAndReconnect(server, client);
    await server.waitForSyncSinces(1);
    // e3 tới lúc sync đang chờ: bị giữ.
    server.emitToAll('order:updated', order(B + 3, 4));
    await raw.nthCall(1);

    client.disconnect();
    release();

    // Người dùng khác (token-2) đăng nhập; phiên mới chưa nhận tin nào (lastSeq 0).
    setToken('token-2');
    server.setSyncReply(() => ({ ok: true, data: { events: [] } }));
    client.connect();
    await waitForStatus(client, 'connected');
    await marker(client, 'marker-1');
    expect(server.syncSinces).toHaveLength(1);

    // Kết nối lại qua refresh (io server disconnect): đây là kết nối lại thật của phiên mới → sync.
    refreshToken.mockResolvedValue(true);
    server.kickAll();
    expect(await server.waitForSyncSinces(2)).toEqual({ lastSeq: 0, token: 'token-2' });
    await waitForStatus(client, 'connected');
    // Ack của sync tới trước ack của mốc: khi mốc xong, kết quả sync đã được xử lý.
    await marker(client, 'marker-2');

    const e9 = order(B + 9, 9);
    server.emitToAll('order:updated', e9);
    await probe.nthCall(2);
    expect(probe.calls).toEqual([e1, e9]);
    expect(client.lastSeq).toBe(B + 9);
  });

  it('D2. sau onAuthFailed, connect() bằng token khác → không sync:since, handler không nhận tin còn sót trong batch của phiên trước', async () => {
    const server = await startServer({ tokens: ['token-A', 'token-B'] });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const spy = createIoSpy();
    // batchWindowMs mặc định: tin của phiên A nằm trong buffer của batcher lúc refresh thất bại.
    const { client, refreshToken, onAuthFailed, setToken } = createTestClient(server, {
      initialToken: 'token-A',
      ioFactory: spy.factory,
    });
    const authFailed = createProbe<undefined>('onAuthFailed');
    onAuthFailed.mockImplementation(() => {
      authFailed.handler(undefined);
    });
    const probe = createProbe<ServerEnvelope<Order>>('order:updated');
    client.on('order:updated', probe.handler);
    const batches: SyncedEvent[][] = [];
    client.onBatch((events) => batches.push([...events]));
    client.connect();
    await waitForStatus(client, 'connected');
    const raw = rawEvents(spy.sockets);

    server.emitToAll('order:updated', order(B + 1, 2));
    server.emitToAll('order:updated', order(B + 2, 3));
    await raw.nthCall(2);
    expect(probe.calls).toEqual([]);

    // Phiên A kết thúc: token bị thu hồi, refresh trả false → onAuthFailed (app đăng xuất).
    refreshToken.mockResolvedValue(false);
    server.revoke('token-A');
    server.kickAll();
    await authFailed.nthCall(1);
    expect(client.status).toBe('offline');
    expect(client.lastSeq).toBe(0);

    // Người dùng B đăng nhập.
    setToken('token-B');
    client.connect();
    await waitForStatus(client, 'connected');
    await marker(client, 'marker-B');
    expect(server.syncSinces).toEqual([]);

    const fresh = order(B + 10, 7);
    server.emitToAll('order:updated', fresh);
    await raw.nthCall(3);
    await vi.advanceTimersByTimeAsync(LIMITS.BATCH_WINDOW_MS);
    expect(probe.calls).toEqual([fresh]);
    expect(batches).toEqual([[synced('order:updated', fresh)]]);
    expect(client.lastSeq).toBe(B + 10);
  });
});

/**
 * Code app (handler `on()`, callback `onBatch`, `onResyncRequired`, `onStatusChange`) gọi
 * `disconnect()` ngay trong lúc được gọi: phần còn lại của lô / vòng gọi thuộc phiên đã kết thúc,
 * không được giao tiếp (D-052). Mọi việc trong một lần xả là đồng bộ, nên khi probe của callback
 * vừa gọi `disconnect()` resolve thì phần còn lại (nếu có) đã chạy xong.
 */
describe('dừng giữa chừng: callback gọi disconnect() (D-052)', () => {
  it('M25. listener onStatusChange gọi disconnect() khi thấy connected ở lần kết nối lại → idle, lastSeq 0, không onResyncRequired; connect() sau đó là lần đầu', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = await connectedWithFirstEvent(server);
    // Kết quả sync (nếu tới) đòi resync: client đã dừng thì không được gọi onResyncRequired.
    server.setSyncReply(() => ({ ok: true, data: { resync: true } }));
    const resync = vi.fn<() => void>();
    client.onResyncRequired(resync);
    const off = client.onStatusChange((status) => {
      if (status === 'connected') client.disconnect();
    });

    await server.stop();
    await waitForStatus(client, 'reconnecting');
    await server.restart();
    await waitForStatus(client, 'idle');
    await drainMicrotasks();
    expect(resync).not.toHaveBeenCalled();
    expect(client.lastSeq).toBe(0);

    off();
    const syncsBefore = server.syncSinces.length;
    client.connect();
    await waitForStatus(client, 'connected');
    await marker(client, 'marker-1');
    expect(server.syncSinces).toHaveLength(syncsBefore);
    expect(resync).not.toHaveBeenCalled();
  });

  it('M43. sync trả [e2, e3], handler gọi disconnect() ở e2 → e3 không tới handler, lastSeq 0', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const e2 = order(B + 2, 3);
    const e3 = order(B + 3, 4);
    server.setSyncReply(() => ({
      ok: true,
      data: { events: [synced('order:updated', e2), synced('order:updated', e3)] },
    }));
    const { client, probe, e1 } = await connectedWithFirstEvent(server);
    client.on('order:updated', (env) => {
      if (env.seq === e2.seq) client.disconnect();
    });

    await dropAndReconnect(server, client);
    await probe.nthCall(2);
    expect(probe.calls).toEqual([e1, e2]);
    expect(client.lastSeq).toBe(0);
    expect(client.status).toBe('idle');
  });

  it('M44. 2 handler cùng sự kiện, handler đầu gọi disconnect() → handler sau không được gọi với tin đó', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server, { overrides: { batchWindowMs: 0 } });
    const e1 = order(B + 1);
    const e2 = order(B + 2, 3);
    const first = createProbe<ServerEnvelope<Order>>('handler đầu');
    const second = createProbe<ServerEnvelope<Order>>('handler sau');
    client.on('order:updated', (env) => {
      first.handler(env);
      if (env.seq === e2.seq) client.disconnect();
    });
    client.on('order:updated', second.handler);
    client.connect();
    await waitForStatus(client, 'connected');

    server.emitToAll('order:updated', e1);
    await second.nthCall(1);
    server.emitToAll('order:updated', e2);
    await first.nthCall(2);
    expect(second.calls).toEqual([e1]);
    expect(client.lastSeq).toBe(0);
    expect(client.status).toBe('idle');
  });

  it('M45. lô 2 tin, handler của tin 1 gọi disconnect() → tin 2 không được giao, onBatch không được gọi', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    // Fake timers để cửa sổ batch (mặc định) không tự xả: lô chỉ xả khi chat:* tới (immediate).
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { client } = createTestClient(server);
    const orders = createProbe<ServerEnvelope<Order>>('order:updated');
    client.on('order:updated', (env) => {
      orders.handler(env);
      client.disconnect();
    });
    const chats = vi.fn<(env: ServerEnvelope<Message>) => void>();
    client.on('chat:message', chats);
    const batches: SyncedEvent[][] = [];
    client.onBatch((events) => batches.push([...events]));
    client.connect();
    await waitForStatus(client, 'connected');

    // o1 nằm trong buffer; m2 (chat:*) xả ngay một lô [o1, m2].
    server.emitToAll('order:updated', order(B + 1));
    server.emitToAll('chat:message', envelope(makeMessage(), B + 2));
    await orders.nthCall(1);
    expect(chats).not.toHaveBeenCalled();
    expect(batches).toEqual([]);
    expect(client.lastSeq).toBe(0);
    expect(client.status).toBe('idle');
  });

  it('M46. 2 callback onBatch, callback đầu gọi disconnect() → callback sau không được gọi với lô đó', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server, { overrides: { batchWindowMs: 0 } });
    const e1 = order(B + 1);
    const e2 = order(B + 2, 3);
    const first = createProbe<SyncedEvent[]>('onBatch đầu');
    const second = createProbe<SyncedEvent[]>('onBatch sau');
    client.onBatch((events) => {
      first.handler([...events]);
      if (events.some((e) => e.envelope.seq === e2.seq)) client.disconnect();
    });
    client.onBatch((events) => {
      second.handler([...events]);
    });
    client.connect();
    await waitForStatus(client, 'connected');

    server.emitToAll('order:updated', e1);
    await second.nthCall(1);
    server.emitToAll('order:updated', e2);
    await first.nthCall(2);
    expect(second.calls).toEqual([[synced('order:updated', e1)]]);
    expect(client.status).toBe('idle');
  });

  it('M47. 2 callback onResyncRequired, callback đầu gọi disconnect() → callback sau không được gọi, tin đang giữ không được giao', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    server.setSyncReply(() => ({ ok: true, data: { resync: true } }));
    const spy = createIoSpy();
    const { client, probe, e1 } = await connectedWithFirstEvent(server, { ioFactory: spy.factory });
    const raw = rawEvents(spy.sockets);
    const first = createProbe<undefined>('onResyncRequired đầu');
    client.onResyncRequired(() => {
      first.handler(undefined);
      client.disconnect();
    });
    const second = vi.fn<() => void>();
    client.onResyncRequired(second);
    const release = server.holdSyncReplies();
    await dropAndReconnect(server, client);
    await server.waitForSyncSinces(1);
    server.emitToAll('order:updated', order(B + 2, 3));
    await raw.nthCall(1);

    release();
    await first.nthCall(1);
    expect(second).not.toHaveBeenCalled();
    expect(probe.calls).toEqual([e1]);
    expect(client.lastSeq).toBe(0);
    expect(client.status).toBe('idle');
  });
});
