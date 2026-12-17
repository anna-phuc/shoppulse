import { afterEach, describe, expect, it } from 'vitest';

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
