import type { Order, ServerEnvelope, SyncedEvent } from '@shoppulse/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ConnectionStatus, RealtimeClient } from '../src';
import { cleanup, createTestClient, startServer } from './helpers/client';
import { envelope, makeOrder, synced } from './helpers/fixtures';
import type { TestServer } from './helpers/test-server';
import { createProbe, waitForStatus } from './helpers/wait';

afterEach(cleanup);

describe('8. on() và hàm huỷ', () => {
  it('handler đăng ký trước connect() vẫn nhận sự kiện', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    const probe = createProbe<ServerEnvelope<Order>>('order:updated');
    client.on('order:updated', probe.handler);

    client.connect();
    await server.waitForConnections(1);
    await waitForStatus(client, 'connected');
    const sent = envelope(makeOrder({ version: 2 }));
    server.emitToAll('order:updated', sent);

    expect(await probe.nthCall(1)).toEqual(sent);
  });

  it('8b. hàm huỷ gỡ đúng handler đó; 2 handler cùng sự kiện độc lập; gọi huỷ 2 lần vô hại', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    const a = createProbe<ServerEnvelope<Order>>('handler A');
    const b = createProbe<ServerEnvelope<Order>>('handler B');
    const offA = client.on('order:updated', a.handler);
    client.on('order:updated', b.handler);
    client.connect();
    await waitForStatus(client, 'connected');

    const first = envelope(makeOrder({ version: 2 }));
    server.emitToAll('order:updated', first);
    expect(await a.nthCall(1)).toEqual(first);
    expect(await b.nthCall(1)).toEqual(first);

    offA();
    const second = envelope(makeOrder({ version: 3 }));
    server.emitToAll('order:updated', second);
    // B nhận `second` nghĩa là A cũng đã có cơ hội nhận (cùng một lần phát).
    expect(await b.nthCall(2)).toEqual(second);
    expect(a.calls).toEqual([first]);

    offA();
    const third = envelope(makeOrder({ version: 4 }));
    server.emitToAll('order:updated', third);
    expect(await b.nthCall(3)).toEqual(third);
    expect(a.calls).toEqual([first]);
  });

  it('8c. handler vẫn nhận (đúng 1 lần) sau khi server ngắt và client kết nối lại', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const { client, refreshToken, setToken } = createTestClient(server);
    refreshToken.mockImplementation(() => {
      setToken('token-2');
      return Promise.resolve(true);
    });
    const probe = createProbe<ServerEnvelope<Order>>('order:updated');
    client.on('order:updated', probe.handler);
    client.connect();
    await waitForStatus(client, 'connected');

    server.revoke('token-1');
    server.kickAll();
    await server.waitForConnections(2);
    await waitForStatus(client, 'connected');

    const afterReconnect = envelope(makeOrder({ version: 5 }));
    const marker = envelope(makeOrder({ version: 6 }));
    server.emitToAll('order:updated', afterReconnect);
    server.emitToAll('order:updated', marker);
    // Tới lúc nhận `marker` thì mọi bản lặp của `afterReconnect` (nếu handler bị gắn 2 lần) đã tới.
    await probe.nthCall(2);
    expect(probe.calls.slice(0, 2)).toEqual([afterReconnect, marker]);
  });
});

describe('8d. onStatusChange', () => {
  it('không gọi lúc đăng ký; hàm huỷ gỡ đúng callback đó', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    const a = vi.fn();
    const b = vi.fn();
    const offA = client.onStatusChange(a);
    client.onStatusChange(b);
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();

    offA();
    client.connect();
    await waitForStatus(client, 'connected');

    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledWith('connecting', 0);
    expect(b).toHaveBeenLastCalledWith('connected', 0);
  });
});

describe('R14. đăng ký cùng một handler 2 lần', () => {
  it('→ 2 đăng ký độc lập; mỗi hàm huỷ chỉ gỡ đăng ký của nó', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    const probe = createProbe<ServerEnvelope<Order>>('handler đăng ký 2 lần');
    // Handler thứ hai đăng ký sau cùng: nó nhận sự kiện nghĩa là `probe` cũng đã có cơ hội nhận.
    const offFirst = client.on('order:updated', probe.handler);
    const offSecond = client.on('order:updated', probe.handler);
    const marker = createProbe<ServerEnvelope<Order>>('mốc');
    client.on('order:updated', marker.handler);
    client.connect();
    await waitForStatus(client, 'connected');

    const first = envelope(makeOrder({ version: 2 }));
    server.emitToAll('order:updated', first);
    await marker.nthCall(1);
    expect(probe.calls).toEqual([first, first]);

    offFirst();
    offFirst();
    const second = envelope(makeOrder({ version: 3 }));
    server.emitToAll('order:updated', second);
    await marker.nthCall(2);
    expect(probe.calls).toEqual([first, first, second]);

    offSecond();
    const third = envelope(makeOrder({ version: 4 }));
    server.emitToAll('order:updated', third);
    await marker.nthCall(3);
    expect(probe.calls).toEqual([first, first, second]);
  });
});

/**
 * M27 (review T09): như R14 nhưng cho `onStatusChange`, `onBatch`, `onResyncRequired`. Mỗi lần
 * đăng ký là một đăng ký riêng, kể cả cùng một callback; hàm huỷ gỡ đúng đăng ký của nó (không
 * gỡ theo giá trị callback), gọi 2 lần vô hại.
 */
describe('M27. đăng ký cùng một callback 2 lần', () => {
  it('onStatusChange: mỗi lần đổi status gọi 2 lần; huỷ lần 1 (gọi 2 lần) chỉ gỡ 1 đăng ký', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    const seen: ConnectionStatus[] = [];
    const cb = (status: ConnectionStatus): void => {
      seen.push(status);
    };
    const offFirst = client.onStatusChange(cb);
    const offSecond = client.onStatusChange(cb);

    client.connect();
    await waitForStatus(client, 'connected');
    expect(seen).toEqual(['connecting', 'connecting', 'connected', 'connected']);

    offFirst();
    offFirst();
    client.disconnect();
    expect(seen.slice(4)).toEqual(['idle']);

    offSecond();
    client.connect();
    await waitForStatus(client, 'connected');
    expect(seen.slice(5)).toEqual([]);
  });

  it('onBatch: mỗi lô gọi 2 lần; huỷ lần 1 (gọi 2 lần) chỉ gỡ 1 đăng ký', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server, { overrides: { batchWindowMs: 0 } });
    const seen: SyncedEvent[][] = [];
    const cb = (events: SyncedEvent[]): void => {
      seen.push([...events]);
    };
    const offFirst = client.onBatch(cb);
    const offSecond = client.onBatch(cb);
    // Mốc đăng ký sau cùng: nó nhận lô nghĩa là `cb` cũng đã có cơ hội nhận.
    const marker = createProbe<SyncedEvent[]>('onBatch mốc');
    client.onBatch(marker.handler);
    client.connect();
    await waitForStatus(client, 'connected');

    const first = envelope(makeOrder({ version: 2 }));
    server.emitToAll('order:updated', first);
    await marker.nthCall(1);
    expect(seen).toEqual([[synced('order:updated', first)], [synced('order:updated', first)]]);

    offFirst();
    offFirst();
    const second = envelope(makeOrder({ version: 3 }));
    server.emitToAll('order:updated', second);
    await marker.nthCall(2);
    expect(seen.slice(2)).toEqual([[synced('order:updated', second)]]);

    offSecond();
    const third = envelope(makeOrder({ version: 4 }));
    server.emitToAll('order:updated', third);
    await marker.nthCall(3);
    expect(seen.slice(3)).toEqual([]);
  });

  it('onResyncRequired: mỗi lần resync gọi 2 lần; huỷ lần 1 (gọi 2 lần) chỉ gỡ 1 đăng ký', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    server.setSyncReply(() => ({ ok: true, data: { resync: true } }));
    const { client } = createTestClient(server, { overrides: { batchWindowMs: 0 } });
    const cb = vi.fn<() => void>();
    const offFirst = client.onResyncRequired(cb);
    const offSecond = client.onResyncRequired(cb);
    const marker = createProbe<undefined>('onResyncRequired mốc');
    client.onResyncRequired(() => {
      marker.handler(undefined);
    });
    client.connect();
    await waitForStatus(client, 'connected');

    await dropAndReconnect(server, client);
    await marker.nthCall(1);
    expect(cb).toHaveBeenCalledTimes(2);

    offFirst();
    offFirst();
    await dropAndReconnect(server, client);
    await marker.nthCall(2);
    expect(cb).toHaveBeenCalledTimes(3);

    offSecond();
    await dropAndReconnect(server, client);
    await marker.nthCall(3);
    expect(cb).toHaveBeenCalledTimes(3);
  });
});

/** Server tắt rồi bật lại: client rớt và tự kết nối lại (lần kết nối lại → `sync:since`). */
async function dropAndReconnect(server: TestServer, client: RealtimeClient): Promise<void> {
  await server.stop();
  await waitForStatus(client, 'reconnecting');
  await server.restart();
  await waitForStatus(client, 'connected');
}
