import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, createTestClient, QUIET_WINDOW_MS, startServer } from './helpers/client';
import { createIoSpy } from './helpers/io-spy';
import { recordStatuses, sleepReal, waitForStatus } from './helpers/wait';

afterEach(cleanup);

describe('vòng đời kết nối', () => {
  it('1. idle → connecting → connected; server tắt → reconnecting (attempt tăng); bật lại → connected, attempt 0', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    const statuses = recordStatuses(client);

    expect(client.status).toBe('idle');
    expect(client.attempt).toBe(0);

    client.connect();
    await server.waitForConnections(1);
    await waitForStatus(client, 'connected');
    expect(statuses).toEqual([
      ['connecting', 0],
      ['connected', 0],
    ]);

    await server.stop();
    await waitForStatus(client, 'reconnecting', (attempt) => attempt >= 2);
    await server.restart();
    await server.waitForConnections(2);
    await waitForStatus(client, 'connected');

    expect(client.attempt).toBe(0);
    const afterDrop = statuses.slice(2);
    // Báo `reconnecting` ngay khi rớt, trước cả lần thử lại đầu tiên (attempt 0).
    expect(afterDrop[0]).toEqual(['reconnecting', 0]);
    expect(afterDrop.at(-1)).toEqual(['connected', 0]);
    const whileDown = afterDrop.slice(0, -1);
    expect(whileDown.every(([status]) => status === 'reconnecting')).toBe(true);
    const attempts = whileDown.map(([, attempt]) => attempt);
    expect(attempts).toEqual([...attempts].sort((a, b) => a - b));
    expect(Math.max(...attempts)).toBeGreaterThanOrEqual(2);
  });

  it('2. disconnect() → idle; server bật lại cũng không tự kết nối', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');

    client.disconnect();
    expect(client.status).toBe('idle');
    await server.waitForDisconnects(1);

    await server.stop();
    await server.restart();
    // Khoảng lặng: đủ cho vài lần reconnect nếu client (sai) vẫn thử lại.
    await sleepReal(QUIET_WINDOW_MS);

    expect(server.handshakes).toHaveLength(1);
    expect(client.status).toBe('idle');
    expect(client.attempt).toBe(0);
  });

  it('E2. connect() 2 lần liên tiếp → server nhận đúng 1 handshake', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);

    client.connect();
    client.connect();
    await server.waitForConnections(1);
    await waitForStatus(client, 'connected');
    // Khoảng lặng: socket/handshake thứ hai (nếu có) phải xuất hiện trong khoảng này.
    await sleepReal(QUIET_WINDOW_MS);

    expect(server.handshakes).toHaveLength(1);
    expect(client.status).toBe('connected');
  });
});

describe('E1. options truyền cho Socket.IO', () => {
  it('mặc định: autoConnect false, chỉ websocket, 1 s → 30 s, randomization 0.5, auth là hàm', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const spy = createIoSpy();
    const { client, setToken } = createTestClient(server, {
      overrides: { reconnection: undefined },
      ioFactory: spy.factory,
    });

    client.connect();
    await server.waitForConnections(1);

    expect(spy.calls).toHaveLength(1);
    const call = spy.calls[0];
    expect(call?.uri).toBe(server.url);
    expect(call?.opts).toMatchObject({
      autoConnect: false,
      transports: ['websocket'],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30_000,
      randomizationFactor: 0.5,
    });

    // `auth` là hàm, đọc getToken() mỗi lần được gọi.
    const auth = call?.opts?.auth;
    expect(typeof auth).toBe('function');
    if (typeof auth !== 'function') return;
    setToken('token-moi');
    const sent = await new Promise<object>((resolve) => {
      auth(resolve);
    });
    expect(sent).toEqual({ token: 'token-moi' });
  });

  it('reconnection tuỳ chỉnh được chuyển đúng sang option của Socket.IO', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const spy = createIoSpy();
    const { client } = createTestClient(server, {
      overrides: { reconnection: { delayMs: 50, maxDelayMs: 400, randomization: 0.2 } },
      ioFactory: spy.factory,
    });

    client.connect();
    await server.waitForConnections(1);

    expect(spy.calls[0]?.opts).toMatchObject({
      reconnectionDelay: 50,
      reconnectionDelayMax: 400,
      randomizationFactor: 0.2,
    });
  });
});

describe('listener của onStatusChange', () => {
  it('R6. listener ném lỗi → disconnect() vẫn ngắt socket thật, idle, listener khác vẫn được gọi, onListenerError nhận lỗi', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const onListenerError = vi.fn<(error: unknown) => void>();
    const { client } = createTestClient(server, { overrides: { onListenerError } });
    client.connect();
    await waitForStatus(client, 'connected');
    const boom = new Error('listener hỏng');
    client.onStatusChange(() => {
      throw boom;
    });
    const other = vi.fn();
    client.onStatusChange(other);

    expect(() => {
      client.disconnect();
    }).not.toThrow();

    expect(client.status).toBe('idle');
    await server.waitForDisconnects(1);
    expect(other).toHaveBeenCalledWith('idle', 0);
    expect(onListenerError).toHaveBeenCalledWith(boom);
  });

  it('R7. listener gọi connect() khi thấy idle → client kết nối được, không kẹt ở connecting', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');
    let reconnectRequested = false;
    client.onStatusChange((status) => {
      if (status === 'idle' && !reconnectRequested) {
        reconnectRequested = true;
        client.connect();
      }
    });

    client.disconnect();

    await server.waitForConnections(2);
    await waitForStatus(client, 'connected');
    expect(reconnectRequested).toBe(true);
    expect(server.handshakes).toHaveLength(2);
  });

  it('N24. listener A gọi connect() khi thấy idle → listener B nhận đúng thứ tự idle → connecting → connected', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');
    let reconnectRequested = false;
    client.onStatusChange((status) => {
      if (status === 'idle' && !reconnectRequested) {
        reconnectRequested = true;
        client.connect();
      }
    });
    const seenByB = recordStatuses(client);

    client.disconnect();

    await server.waitForConnections(2);
    await waitForStatus(client, 'connected');
    expect(seenByB).toEqual([
      ['idle', 0],
      ['connecting', 0],
      ['connected', 0],
    ]);
  });

  it('R15. listener gọi disconnect() khi thấy connecting → idle, server không nhận handshake nào', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    let stopRequested = false;
    client.onStatusChange((status) => {
      if (status === 'connecting' && !stopRequested) {
        stopRequested = true;
        client.disconnect();
      }
    });

    client.connect();
    // Khoảng lặng: handshake (nếu client vẫn mở socket sau disconnect()) phải tới trong khoảng này.
    await sleepReal(QUIET_WINDOW_MS);

    expect(stopRequested).toBe(true);
    expect(client.status).toBe('idle');
    expect(server.handshakes).toHaveLength(0);
  });
});

describe('R8. chuỗi status khi disconnect()', () => {
  it('khi đang connected: đúng [idle]; gọi 2 lần chỉ báo 1 lần', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');
    const statuses = recordStatuses(client);

    client.disconnect();
    client.disconnect();
    await server.waitForDisconnects(1);
    // Khoảng lặng: không được có status nào (ví dụ offline) báo muộn sau idle.
    await sleepReal(QUIET_WINDOW_MS);

    expect(statuses).toEqual([['idle', 0]]);
  });

  it('khi đang reconnecting: đúng [idle]; gọi 2 lần chỉ báo 1 lần', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');
    await server.stop();
    await waitForStatus(client, 'reconnecting');
    const statuses = recordStatuses(client);

    client.disconnect();
    client.disconnect();
    // Khoảng lặng: không được có status nào báo muộn sau idle.
    await sleepReal(QUIET_WINDOW_MS);

    expect(statuses).toEqual([['idle', 0]]);
  });
});

describe('R9. nhiều client', () => {
  it('2 client cùng URL → 2 socket riêng; ngắt một cái không ảnh hưởng cái kia', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const a = createTestClient(server);
    const b = createTestClient(server);

    a.client.connect();
    b.client.connect();
    await server.waitForConnections(2);
    await waitForStatus(a.client, 'connected');
    await waitForStatus(b.client, 'connected');

    a.client.disconnect();
    await server.waitForDisconnects(1);
    expect(a.client.status).toBe('idle');
    expect(b.client.status).toBe('connected');
  });
});

describe('R11. lỗi handshake không phải UNAUTHORIZED', () => {
  it('→ offline, không refresh, không tự thử lại; connect() sau đó (server đã cho phép) → connected', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    server.setHandshakeError('SERVER_BUSY');
    const { client, refreshToken, onAuthFailed } = createTestClient(server);

    client.connect();
    await waitForStatus(client, 'offline');
    // Khoảng lặng: không được tự thử handshake lại.
    await sleepReal(QUIET_WINDOW_MS);
    expect(server.handshakes).toHaveLength(1);
    expect(refreshToken).not.toHaveBeenCalled();
    expect(onAuthFailed).not.toHaveBeenCalled();

    server.setHandshakeError(null);
    client.connect();

    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-1', accepted: true });
    await waitForStatus(client, 'connected');
  });
});
