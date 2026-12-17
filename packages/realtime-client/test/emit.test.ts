import type { ChatTypingPayload } from '@shoppulse/shared-types';
import { afterEach, describe, expect, it } from 'vitest';

import { cleanup, createTestClient, startServer, type TestClient } from './helpers/client';
import { createIoSpy, expirePing } from './helpers/io-spy';
import { waitForStatus } from './helpers/wait';

afterEach(cleanup);

function typing(conversationId: string): ChatTypingPayload {
  return { conversationId, isTyping: true };
}

/**
 * `emit()` không kết nối thì bỏ tin, không xếp hàng (D-050). Cách bắt: sau khi kết nối lại gửi
 * một tin "mốc"; Socket.IO giữ thứ tự trên một socket, nên tin cũ nếu bị xếp hàng sẽ tới server
 * trước tin mốc.
 */
describe('R5. emit() không ack', () => {
  it('khi đã kết nối → server nhận', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');

    client.emit('chat:typing', typing('conv_1'));

    await server.waitForTypings(1);
    expect(server.typings).toEqual([typing('conv_1')]);
  });

  it('khi idle (chưa connect) → bỏ tin; sau khi kết nối server không nhận tin cũ', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);

    client.emit('chat:typing', typing('tin-cu'));
    client.connect();
    await waitForStatus(client, 'connected');
    client.emit('chat:typing', typing('moc'));

    await server.waitForTypings(1);
    expect(server.typings).toEqual([typing('moc')]);
  });

  it('khi reconnecting → bỏ tin; sau khi kết nối lại server không nhận tin cũ', async () => {
    const server = await startServer({ tokens: ['token-1'] });
    const { client } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');
    await server.stop();
    await waitForStatus(client, 'reconnecting');

    client.emit('chat:typing', typing('tin-cu'));
    await server.restart();
    await server.waitForConnections(2);
    await waitForStatus(client, 'connected');
    client.emit('chat:typing', typing('moc'));

    await server.waitForTypings(1);
    expect(server.typings).toEqual([typing('moc')]);
  });

  it('X5: disconnect(), emit, connect() bằng token khác → server không nhận tin cũ', async () => {
    const server = await startServer({ tokens: ['token-1', 'token-2'] });
    const { client, setToken } = createTestClient(server);
    client.connect();
    await waitForStatus(client, 'connected');

    client.disconnect();
    await server.waitForDisconnects(1);
    client.emit('chat:typing', typing('cua-token-1'));
    setToken('token-2');
    client.connect();
    expect(await server.waitForHandshake(2)).toEqual({ token: 'token-2', accepted: true });
    await waitForStatus(client, 'connected');
    client.emit('chat:typing', typing('moc'));

    await server.waitForTypings(1);
    expect(server.typings).toEqual([typing('moc')]);
  });
});

/**
 * Ping quá hạn nhưng socket chưa báo ngắt (máy vừa thức dậy, `expirePing`): `socket.connected` vẫn
 * `true` nên client không bỏ tin, Socket.IO đưa tin vào `sendBuffer` (D-050, giới hạn đã biết).
 * Sau đó client dừng theo cách `stop` mô tả, người dùng khác đăng nhập (token-B) và connect().
 * Mọi đường dừng đều phải xoá `sendBuffer`, nếu không Socket.IO gửi bù tin cũ ngay khi nối lại,
 * dưới token-B (X5). Tin mốc gửi sau khi nối lại: tin cũ nếu còn trong buffer sẽ tới trước nó.
 */
async function expectBufferedMessageDroppedAfterStop(
  stop: (ctx: TestClient) => Promise<void> | void,
): Promise<void> {
  const server = await startServer({ tokens: ['token-1'] });
  const spy = createIoSpy();
  const ctx = createTestClient(server, { ioFactory: spy.factory });
  const socket = spy.sockets[0];
  if (!socket) throw new Error('client chưa tạo socket');
  ctx.client.connect();
  await waitForStatus(ctx.client, 'connected');
  // Token-1 hết hiệu lực: lần kết nối lại sau ping timeout (nếu có) bị UNAUTHORIZED.
  server.revoke('token-1');

  expirePing(socket);
  ctx.client.emit('chat:typing', typing('cua-token-1'));
  // Tiền đề của kịch bản: tin nằm trong buffer, chưa tới server.
  expect(socket.sendBuffer).toHaveLength(1);

  await stop(ctx);
  server.accept('token-B');
  ctx.setToken('token-B');
  ctx.client.connect();
  await waitForStatus(ctx.client, 'connected');
  expect(server.handshakes.at(-1)).toEqual({ token: 'token-B', accepted: true });
  ctx.client.emit('chat:typing', typing('moc'));

  await server.waitForTypings(1);
  expect(server.typings.map((t) => t.conversationId)).toEqual(['moc']);
}

describe('tin trong sendBuffer khi ping quá hạn (D-050)', () => {
  it('R17. → ping timeout → UNAUTHORIZED → refresh false → onAuthFailed → connect() bằng token khác → server không nhận tin cũ', async () => {
    await expectBufferedMessageDroppedAfterStop(async ({ client, refreshToken, onAuthFailed }) => {
      await waitForStatus(client, 'offline');
      expect(refreshToken).toHaveBeenCalledTimes(1);
      expect(onAuthFailed).toHaveBeenCalledTimes(1);
    });
  });

  it('N20. → disconnect() → connect() bằng token khác → server không nhận tin cũ', async () => {
    await expectBufferedMessageDroppedAfterStop(({ client }) => {
      // Dừng ngay, trước tick mà engine đóng vì ping timeout: tin vẫn nằm trong buffer.
      client.disconnect();
    });
  });
});
