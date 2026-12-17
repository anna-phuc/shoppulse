import { afterEach, describe, expect, it } from 'vitest';

import type { ConnectionStatus } from '../src';
import { cleanup, createTestClient, QUIET_WINDOW_MS, startServer } from './helpers/client';
import { deferred, recordStatuses, sleepReal, waitForStatus } from './helpers/wait';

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
});
