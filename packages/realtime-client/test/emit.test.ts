import type { ChatTypingPayload } from '@shoppulse/shared-types';
import { afterEach, describe, expect, it } from 'vitest';

import { cleanup, createTestClient, startServer } from './helpers/client';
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
