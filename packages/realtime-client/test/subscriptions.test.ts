import type { Order, ServerEnvelope } from '@shoppulse/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, createTestClient, startServer } from './helpers/client';
import { envelope, makeOrder } from './helpers/fixtures';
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
