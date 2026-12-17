/**
 * T10 – Batcher (test 1–4, B5) và batcher bên trong RealtimeClient (B6, B7).
 *
 * Mọi mốc thời gian dùng fake timers (CLAUDE.md): không có test nào chờ đồng hồ thật.
 */
import type {
  ChatReadBroadcast,
  ChatTypingBroadcast,
  Message,
  Order,
  ServerEnvelope,
  SyncedEvent,
} from '@shoppulse/shared-types';
import { LIMITS } from '@shoppulse/shared-types';
import type { Socket } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBatcher } from '../src';
import { cleanup, createTestClient, startServer } from './helpers/client';
import { envelope, makeMessage, makeOrder, synced } from './helpers/fixtures';
import { createIoSpy } from './helpers/io-spy';
import { createProbe, waitForStatus } from './helpers/wait';

afterEach(cleanup);

/** Batcher trên chuỗi, ghi lại mỗi lần xả kèm thời điểm (ms kể từ lúc tạo, theo Date giả). */
function setupBatcher(windowMs: number, immediate?: (item: string) => boolean) {
  vi.useFakeTimers();
  const start = Date.now();
  const flushes: string[][] = [];
  const flushTimes: number[] = [];
  const batcher = createBatcher<string>({
    windowMs,
    flush: (items) => {
      // Sao chép: batcher có thể dùng lại mảng sau khi xả.
      flushes.push([...items]);
      flushTimes.push(Date.now() - start);
    },
    ...(immediate ? { immediate } : {}),
  });
  return { batcher, flushes, flushTimes };
}

const isChat = (item: string): boolean => item.startsWith('chat:');

describe('createBatcher', () => {
  it('1. 10 item trong 100 ms, window 250 ms → đúng 1 lần xả 10 item, tại 250 ms', () => {
    const { batcher, flushes, flushTimes } = setupBatcher(250);
    const items = Array.from({ length: 10 }, (_, i) => `order:${String(i)}`);
    for (const item of items) {
      batcher.push(item);
      vi.advanceTimersByTime(10);
    }
    // t = 100
    expect(flushes).toEqual([]);
    vi.advanceTimersByTime(149);
    expect(flushes).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(flushes).toEqual([items]);
    expect(flushTimes).toEqual([250]);

    // Không có item mới → không xả thêm lần nào (không xả lô rỗng).
    vi.advanceTimersByTime(1000);
    expect(flushes).toHaveLength(1);
  });

  it('2. item liên tục mỗi 50 ms trong 1 giây → xả đều đặn 4 lần (250/500/750/1000 ms), không dồn tới cuối', () => {
    const { batcher, flushes, flushTimes } = setupBatcher(250);
    const items = Array.from({ length: 20 }, (_, i) => `order:${String(i)}`);
    // Item thứ i vào lúc t = 50·i; sau mỗi item tua 50 ms.
    for (const item of items) {
      batcher.push(item);
      vi.advanceTimersByTime(50);
    }
    // Debounce sẽ chỉ xả 1 lần sau item cuối (t ≥ 1200); throttle-window xả trong lúc item còn đến.
    expect(flushTimes).toEqual([250, 500, 750, 1000]);
    expect(flushes).toEqual([
      items.slice(0, 5),
      items.slice(5, 10),
      items.slice(10, 15),
      items.slice(15),
    ]);
  });

  it('3. immediate → MỘT lần xả gồm buffer cũ rồi tới item immediate, đúng thứ tự; cửa sổ cũ bị huỷ', () => {
    const { batcher, flushes } = setupBatcher(250, isChat);
    batcher.push('order:1');
    batcher.push('order:2');
    vi.advanceTimersByTime(100);
    batcher.push('chat:1');
    // Ngay lúc push, không cần tua.
    expect(flushes).toEqual([['order:1', 'order:2', 'chat:1']]);

    // Hẹn giờ của cửa sổ cũ không còn xả lô rỗng.
    vi.advanceTimersByTime(1000);
    expect(flushes).toHaveLength(1);

    // Buffer rỗng + immediate → xả riêng item đó.
    batcher.push('chat:2');
    expect(flushes).toEqual([['order:1', 'order:2', 'chat:1'], ['chat:2']]);

    // Sau đó item thường vẫn được gom theo cửa sổ.
    batcher.push('order:3');
    expect(flushes).toHaveLength(2);
    vi.advanceTimersByTime(250);
    expect(flushes).toEqual([['order:1', 'order:2', 'chat:1'], ['chat:2'], ['order:3']]);
  });

  it('4. windowMs = 0 → mỗi item một lần xả, ngay lúc push', () => {
    const { batcher, flushes } = setupBatcher(0);
    batcher.push('order:1');
    expect(flushes).toEqual([['order:1']]);
    batcher.push('order:2');
    batcher.push('order:3');
    expect(flushes).toEqual([['order:1'], ['order:2'], ['order:3']]);
  });

  it('B5. setWindowMs xả buffer hiện có trước, rồi mới áp cửa sổ mới (kể cả 0)', () => {
    const { batcher, flushes } = setupBatcher(250);
    // Buffer rỗng → đổi cửa sổ không xả lô rỗng.
    batcher.setWindowMs(250);
    expect(flushes).toEqual([]);

    batcher.push('order:1');
    batcher.push('order:2');
    vi.advanceTimersByTime(100);
    batcher.setWindowMs(1000);
    expect(flushes).toEqual([['order:1', 'order:2']]);

    batcher.push('order:3');
    vi.advanceTimersByTime(999);
    expect(flushes).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(flushes).toEqual([['order:1', 'order:2'], ['order:3']]);

    batcher.push('order:4');
    batcher.setWindowMs(0);
    expect(flushes).toEqual([['order:1', 'order:2'], ['order:3'], ['order:4']]);
    batcher.push('order:5');
    expect(flushes).toEqual([['order:1', 'order:2'], ['order:3'], ['order:4'], ['order:5']]);
  });

  it('B5b. clear() bỏ buffer và huỷ cửa sổ đang chờ: item sau đó mở cửa sổ mới của riêng nó', () => {
    const { batcher, flushes, flushTimes } = setupBatcher(250);
    batcher.push('order:1');
    vi.advanceTimersByTime(100);
    batcher.clear();
    vi.advanceTimersByTime(100);
    // t = 200: cửa sổ cũ (hết hạn ở 250) phải đã bị huỷ, item này chờ tới 450.
    batcher.push('order:2');
    vi.advanceTimersByTime(50);
    expect(flushes).toEqual([]);
    vi.advanceTimersByTime(199);
    expect(flushes).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(flushes).toEqual([['order:2']]);
    expect(flushTimes).toEqual([450]);
  });

  it('M07. flush gọi lại push(x) rồi setWindowMs(0) ngay trong lúc xả → không lặp lô, x vào lô sau', () => {
    vi.useFakeTimers();
    const flushes: string[][] = [];
    let reentered = false;
    const batcher = createBatcher<string>({
      windowMs: 250,
      flush: (items) => {
        flushes.push([...items]);
        if (reentered) return;
        reentered = true;
        batcher.push('x');
        batcher.setWindowMs(0);
      },
    });
    batcher.push('a');
    batcher.push('b');
    vi.advanceTimersByTime(250);
    expect(flushes).toEqual([['a', 'b'], ['x']]);
    vi.advanceTimersByTime(1000);
    expect(flushes).toHaveLength(2);
  });
});

/** Socket thô của client (createIoSpy): nghe được sự kiện tới client trước khi client xử lý xong. */
function rawSocket(sockets: Socket[]): Socket {
  const socket = sockets[0];
  if (!socket) throw new Error('client chưa tạo socket');
  return socket;
}

describe('RealtimeClient: on() và onBatch() đi qua batcher (D-052)', () => {
  it('B6. gom theo batchWindowMs mặc định; chat:* xả ngay; setBatchWindow đổi lúc đang chạy; on và onBatch cùng thứ tự', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    // Fake timers TRƯỚC khi tạo client (Socket.IO giữ setTimeout lúc tạo Manager); chỉ fake
    // setTimeout/clearTimeout để I/O với server thật vẫn chạy.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const spy = createIoSpy();
    const { client } = createTestClient(server, { ioFactory: spy.factory });
    const order = log<ServerEnvelope<Order>>();
    const chat = log<ServerEnvelope<Message>>();
    const onLog: string[] = [];
    client.on('order:updated', (env) => {
      onLog.push(`order:${String(env.seq)}`);
      order.handler(env);
    });
    client.on('chat:message', (env) => {
      onLog.push(`chat:${String(env.seq)}`);
      chat.handler(env);
    });
    const batches: SyncedEvent[][] = [];
    client.onBatch((events) => {
      batches.push([...events]);
    });
    client.connect();
    await waitForStatus(client, 'connected');

    // Đếm mọi sự kiện socket thô nhận được: chờ theo sự kiện, không theo thời gian.
    const raw = createProbe<string>('socket thô nhận sự kiện');
    rawSocket(spy.sockets).onAny((event: string) => {
      raw.handler(event);
    });

    const o1 = envelope(makeOrder({ version: 2 }));
    const o2 = envelope(makeOrder({ version: 3 }));
    const o3 = envelope(makeOrder({ version: 4 }));
    server.emitToAll('order:updated', o1);
    server.emitToAll('order:updated', o2);
    server.emitToAll('order:updated', o3);
    await raw.nthCall(3);
    expect(order.calls).toEqual([]);
    expect(batches).toEqual([]);

    await vi.advanceTimersByTimeAsync(LIMITS.BATCH_WINDOW_MS - 1);
    expect(batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(batches).toEqual([
      [synced('order:updated', o1), synced('order:updated', o2), synced('order:updated', o3)],
    ]);
    expect(order.calls).toEqual([o1, o2, o3]);

    // chat:* xả ngay cùng buffer đang chờ, không tua đồng hồ.
    const o4 = envelope(makeOrder({ version: 5 }));
    const m5 = envelope(makeMessage());
    server.emitToAll('order:updated', o4);
    server.emitToAll('chat:message', m5);
    await raw.nthCall(5);
    expect(batches).toHaveLength(2);
    expect(batches[1]).toEqual([synced('order:updated', o4), synced('chat:message', m5)]);
    expect(chat.calls).toEqual([m5]);

    // setBatchWindow(0): từng sự kiện xả ngay (T21 so sánh bật/tắt).
    client.setBatchWindow(0);
    const o6 = envelope(makeOrder({ version: 6 }));
    server.emitToAll('order:updated', o6);
    await raw.nthCall(6);
    expect(batches[2]).toEqual([synced('order:updated', o6)]);

    // setBatchWindow(1000): cửa sổ mới có hiệu lực.
    client.setBatchWindow(1000);
    const o7 = envelope(makeOrder({ version: 7 }));
    server.emitToAll('order:updated', o7);
    await raw.nthCall(7);
    await vi.advanceTimersByTimeAsync(999);
    expect(batches).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(batches[3]).toEqual([synced('order:updated', o7)]);

    // on() thấy đúng thứ tự mà onBatch thấy.
    expect(onLog).toEqual(
      batches
        .flat()
        .map((e) => `${e.event === 'chat:message' ? 'chat' : 'order'}:${String(e.envelope.seq)}`),
    );
  });

  it('B7. handler on() ném lỗi ở tin đầu của một lô → lỗi tới onListenerError; các tin đứng SAU trong cùng lô vẫn tới mọi handler; onBatch vẫn nhận cả lô', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const spy = createIoSpy();
    const onListenerError = vi.fn<(error: unknown) => void>();
    // batchWindowMs mặc định: 3 tin nằm chung một lô.
    const { client } = createTestClient(server, {
      ioFactory: spy.factory,
      overrides: { onListenerError },
    });
    const e1 = envelope(makeOrder({ version: 2 }));
    const e2 = envelope(makeOrder({ version: 3 }));
    const e3 = envelope(makeOrder({ version: 4 }));
    const boom = new Error('handler hỏng');
    const throwing = log<ServerEnvelope<Order>>();
    client.on('order:updated', (env) => {
      throwing.handler(env);
      if (env.seq === e1.seq) throw boom;
    });
    const other = log<ServerEnvelope<Order>>();
    client.on('order:updated', other.handler);
    const batches: SyncedEvent[][] = [];
    client.onBatch((events) => {
      batches.push([...events]);
    });
    client.connect();
    await waitForStatus(client, 'connected');
    const raw = createProbe<string>('socket thô nhận sự kiện');
    rawSocket(spy.sockets).onAny((event: string) => {
      raw.handler(event);
    });

    server.emitToAll('order:updated', e1);
    server.emitToAll('order:updated', e2);
    server.emitToAll('order:updated', e3);
    await raw.nthCall(3);
    await vi.advanceTimersByTimeAsync(LIMITS.BATCH_WINDOW_MS);

    // Chính handler vừa ném lỗi cũng vẫn nhận e2, e3.
    expect(throwing.calls).toEqual([e1, e2, e3]);
    expect(other.calls).toEqual([e1, e2, e3]);
    expect(batches).toEqual([
      [synced('order:updated', e1), synced('order:updated', e2), synced('order:updated', e3)],
    ]);
    expect(onListenerError).toHaveBeenCalledTimes(1);
    expect(onListenerError).toHaveBeenCalledWith(boom);
  });

  it('B7a. callback onBatch ném lỗi → lỗi tới onListenerError; callback khác vẫn nhận; lô kế tiếp vẫn được xả bình thường', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const spy = createIoSpy();
    const onListenerError = vi.fn<(error: unknown) => void>();
    const { client } = createTestClient(server, {
      ioFactory: spy.factory,
      overrides: { onListenerError },
    });
    const boom = new Error('onBatch hỏng');
    const throwing = log<SyncedEvent[]>();
    client.onBatch((events) => {
      throwing.handler([...events]);
      // Chỉ ném ở lô đầu, để thấy lô sau vẫn tới chính callback này.
      if (throwing.calls.length === 1) throw boom;
    });
    const other = log<SyncedEvent[]>();
    client.onBatch((events) => {
      other.handler([...events]);
    });
    const handler = log<ServerEnvelope<Order>>();
    client.on('order:updated', handler.handler);
    client.connect();
    await waitForStatus(client, 'connected');
    const raw = createProbe<string>('socket thô nhận sự kiện');
    rawSocket(spy.sockets).onAny((event: string) => {
      raw.handler(event);
    });

    const e1 = envelope(makeOrder({ version: 2 }));
    server.emitToAll('order:updated', e1);
    await raw.nthCall(1);
    await vi.advanceTimersByTimeAsync(LIMITS.BATCH_WINDOW_MS);
    expect(onListenerError).toHaveBeenCalledTimes(1);
    expect(onListenerError).toHaveBeenCalledWith(boom);
    expect(other.calls).toEqual([[synced('order:updated', e1)]]);

    const e2 = envelope(makeOrder({ version: 3 }));
    server.emitToAll('order:updated', e2);
    await raw.nthCall(2);
    await vi.advanceTimersByTimeAsync(LIMITS.BATCH_WINDOW_MS);
    expect(throwing.calls).toEqual([[synced('order:updated', e1)], [synced('order:updated', e2)]]);
    expect(other.calls).toEqual([[synced('order:updated', e1)], [synced('order:updated', e2)]]);
    expect(handler.calls).toEqual([e1, e2]);
    expect(onListenerError).toHaveBeenCalledTimes(1);
  });

  it('M09. disconnect() huỷ cửa sổ đang chờ: tin đầu tiên của phiên mới tới lúc 200 ms được xả lúc 450 ms, không phải 250 ms', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const spy = createIoSpy();
    const { client } = createTestClient(server, { ioFactory: spy.factory });
    const batches: SyncedEvent[][] = [];
    client.onBatch((events) => {
      batches.push([...events]);
    });
    client.connect();
    await waitForStatus(client, 'connected');
    const raw = createProbe<string>('socket thô nhận sự kiện');
    rawSocket(spy.sockets).onAny((event: string) => {
      raw.handler(event);
    });

    // t = 0: tin của phiên cũ mở cửa sổ (hết hạn ở 250).
    server.emitToAll('order:updated', envelope(makeOrder({ version: 2 })));
    await raw.nthCall(1);
    await vi.advanceTimersByTimeAsync(100);
    // t = 100: dừng; phiên mới.
    client.disconnect();
    client.connect();
    await waitForStatus(client, 'connected');
    await vi.advanceTimersByTimeAsync(100);
    // t = 200: tin đầu của phiên mới mở cửa sổ của riêng nó.
    const fresh = envelope(makeOrder({ version: 3 }));
    server.emitToAll('order:updated', fresh);
    await raw.nthCall(2);

    await vi.advanceTimersByTimeAsync(50);
    expect(batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(199);
    expect(batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(batches).toEqual([[synced('order:updated', fresh)]]);
  });

  it('M50. mọi chat:* xả ngay, không riêng chat:message: chat:typing và chat:read không chờ cửa sổ', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const spy = createIoSpy();
    const { client } = createTestClient(server, { ioFactory: spy.factory });
    const batches: SyncedEvent[][] = [];
    client.onBatch((events) => {
      batches.push([...events]);
    });
    client.connect();
    await waitForStatus(client, 'connected');
    const raw = createProbe<string>('socket thô nhận sự kiện');
    rawSocket(spy.sockets).onAny((event: string) => {
      raw.handler(event);
    });

    const o1 = envelope(makeOrder({ version: 2 }));
    const typing: ChatTypingBroadcast = {
      conversationId: 'conv_1',
      sender: 'customer',
      isTyping: true,
    };
    const t2 = envelope(typing);
    server.emitToAll('order:updated', o1);
    server.emitToAll('chat:typing', t2);
    await raw.nthCall(2);
    // Không tua đồng hồ: chat:typing xả ngay cùng buffer đang chờ.
    expect(batches).toEqual([[synced('order:updated', o1), synced('chat:typing', t2)]]);

    const read: ChatReadBroadcast = {
      conversationId: 'conv_1',
      reader: 'admin',
      readAt: '2026-12-17T08:00:00.000Z',
    };
    const r3 = envelope(read);
    server.emitToAll('chat:read', r3);
    await raw.nthCall(3);
    expect(batches).toEqual([
      [synced('order:updated', o1), synced('chat:typing', t2)],
      [synced('chat:read', r3)],
    ]);
  });
});

/** Ghi lại các lần gọi (không cần chờ). */
function log<A>(): { handler: (arg: A) => void; calls: A[] } {
  const calls: A[] = [];
  return {
    calls,
    handler: (arg) => {
      calls.push(arg);
    },
  };
}
