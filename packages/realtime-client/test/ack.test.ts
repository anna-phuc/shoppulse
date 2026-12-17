import { LIMITS } from '@shoppulse/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, createTestClient, startServer } from './helpers/client';
import { chatSendPayload, messageFrom } from './helpers/fixtures';
import { settlesImmediately, waitForStatus } from './helpers/wait';

afterEach(cleanup);

const NOT_CONNECTED = { ok: false, error: { code: 'UNAVAILABLE', message: 'NOT_CONNECTED' } };
const ACK_TIMEOUT = { ok: false, error: { code: 'UNAVAILABLE', message: 'ACK_TIMEOUT' } };

/**
 * Socket.IO client giữ hàm `setTimeout` từ lúc tạo Manager, nên fake timers phải bật TRƯỚC khi
 * tạo client. Chỉ fake setTimeout/clearTimeout: setImmediate và nextTick giữ thật để I/O của
 * server thật vẫn chạy.
 */
function useFakeAckTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
}

/** Theo dõi promise đã xong chưa mà không chờ nó. */
function track<T>(promise: Promise<T>): { settled: () => boolean } {
  let done = false;
  promise.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  return { settled: () => done };
}

describe('6. emitWithAck có ack', () => {
  it('server ack thành công → resolve { ok: true, data }', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');

    const payload = chatSendPayload();
    const result = await client.emitWithAck('chat:send', payload);

    expect(result).toEqual({ ok: true, data: messageFrom(payload) });
    expect(server.chatSends).toEqual([payload]);
  });

  it('server ack lỗi → trả nguyên lỗi của server', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const serverError = {
      ok: false,
      error: { code: 'FORBIDDEN', message: 'Không phải hội thoại của bạn' },
    } as const;
    server.setChatSendReply(() => serverError);
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');

    await expect(client.emitWithAck('chat:send', chatSendPayload())).resolves.toEqual(serverError);
  });
});

describe('6. emitWithAck hết giờ (fake timers)', () => {
  it('server không ack → sau LIMITS.ACK_TIMEOUT_MS (mặc định) resolve ACK_TIMEOUT, không reject', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    server.setChatSendReply(null);
    useFakeAckTimers();
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');

    const pending = client.emitWithAck('chat:send', chatSendPayload());
    const tracked = track(pending);
    await server.waitForChatSends(1);

    await vi.advanceTimersByTimeAsync(LIMITS.ACK_TIMEOUT_MS - 1);
    expect(tracked.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(tracked.settled()).toBe(true);
    await expect(pending).resolves.toEqual(ACK_TIMEOUT);
  });

  it('ackTimeoutMs tuỳ chỉnh được dùng thay mặc định', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    server.setChatSendReply(null);
    useFakeAckTimers();
    const { client } = createTestClient(server, { overrides: { ackTimeoutMs: 1500 } });
    client.connect();
    await waitForStatus(client, 'connected');

    const pending = client.emitWithAck('chat:send', chatSendPayload());
    const tracked = track(pending);
    await server.waitForChatSends(1);

    await vi.advanceTimersByTimeAsync(1499);
    expect(tracked.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual(ACK_TIMEOUT);
  });
});

describe('7. emitWithAck khi không kết nối → lỗi ngay, không xếp hàng', () => {
  it('khi idle (chưa connect)', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);

    const early = client.emitWithAck('chat:send', chatSendPayload({ clientId: 'som' }));
    expect(await settlesImmediately(early)).toBe(true);
    await expect(early).resolves.toEqual(NOT_CONNECTED);

    client.connect();
    await waitForStatus(client, 'connected');
    // Mốc: Socket.IO giữ thứ tự trên một socket, nên nếu tin "som" bị xếp hàng thì server đã
    // nhận nó trước tin mốc.
    const marker = chatSendPayload({ clientId: 'moc' });
    await client.emitWithAck('chat:send', marker);
    expect(server.chatSends).toEqual([marker]);
  });

  it('khi đang reconnecting (server tắt)', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');
    await server.stop();
    await waitForStatus(client, 'reconnecting');

    const during = client.emitWithAck('chat:send', chatSendPayload({ clientId: 'luc-mat-mang' }));
    expect(await settlesImmediately(during)).toBe(true);
    await expect(during).resolves.toEqual(NOT_CONNECTED);

    await server.restart();
    await waitForStatus(client, 'connected');
    const marker = chatSendPayload({ clientId: 'moc' });
    await client.emitWithAck('chat:send', marker);
    expect(server.chatSends).toEqual([marker]);
  });
});

describe('R10. mất kết nối khi đang chờ ack', () => {
  it('→ resolve ACK_TIMEOUT trước macrotask kế tiếp, không reject', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    server.setChatSendReply(null);
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');

    const pending = client.emitWithAck('chat:send', chatSendPayload());
    await server.waitForChatSends(1);
    await server.stop();
    await waitForStatus(client, 'reconnecting');

    expect(await settlesImmediately(pending)).toBe(true);
    await expect(pending).resolves.toEqual(ACK_TIMEOUT);
  });
});
