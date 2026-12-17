/**
 * Server Socket.IO THẬT cho test realtime-client: cổng ngẫu nhiên, auth giả lập.
 *
 * - Auth: `handshake.auth.token` phải nằm trong tập token hợp lệ (`accept`/`revoke`), sai thì
 *   `next(new Error('UNAUTHORIZED'))` giống server thật (apps/server, D-030).
 * - Mọi handshake (kể cả bị từ chối), kết nối, `chat:send`, `chat:typing` đều được ghi lại và
 *   chờ được.
 * - `setHandshakeError(msg)`: từ chối MỌI handshake bằng `new Error(msg)` (lỗi không phải auth).
 * - `setKickOnConnect(true)`: ngắt (`io server disconnect`) ngay sau mỗi kết nối thành công.
 * - `holdHandshakes()`: handshake vẫn được ghi lại ngay khi tới, nhưng câu trả lời (chấp nhận hay
 *   `connect_error`) bị giữ tới khi gọi hàm thả mà nó trả về. Dùng để ép thứ tự giữa lời từ chối
 *   và việc khác phía client (R3b).
 * - `stop()` đóng server: client nhận `transport close` và Socket.IO tự reconnect.
 *   `restart()` mở lại đúng cổng cũ. `kickAll()` = `socket.disconnect(true)` như khi access
 *   token hết hạn: client nhận `io server disconnect` và Socket.IO KHÔNG tự reconnect.
 * - Trạng thái (token, nhật ký) giữ nguyên qua `stop()`/`restart()`.
 */
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type {
  AckResult,
  ChatSendPayload,
  ChatTypingPayload,
  ClientToServerEvents,
  InterServerEvents,
  Message,
  ServerEnvelope,
  ServerEventName,
  ServerEventPayloads,
  ServerToClientEvents,
} from '@shoppulse/shared-types';
import { Server } from 'socket.io';

import { messageFrom } from './fixtures';
import { withTimeout } from './wait';

type TestIo = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents>;

export type Handshake = { token: unknown; accepted: boolean };

/** Cách server trả lời `chat:send`; `null` = không ack (để client hết giờ chờ). */
export type ChatSendReply = ((payload: ChatSendPayload) => AckResult<Message>) | null;

export type TestServer = {
  readonly url: string;
  /** Mọi handshake theo thứ tự, kể cả bị từ chối. */
  readonly handshakes: readonly Handshake[];
  /** Mọi `chat:send` server đã nhận, theo thứ tự. */
  readonly chatSends: readonly ChatSendPayload[];
  /** Mọi `chat:typing` (sự kiện không ack) server đã nhận, theo thứ tự. */
  readonly typings: readonly ChatTypingPayload[];
  accept(token: string): void;
  revoke(token: string): void;
  setChatSendReply(reply: ChatSendReply): void;
  /** `null` = auth bình thường; chuỗi = từ chối mọi handshake bằng `new Error(chuỗi)`. */
  setHandshakeError(message: string | null): void;
  /** `true` = gọi `socket.disconnect(true)` ngay sau mỗi kết nối thành công. */
  setKickOnConnect(on: boolean): void;
  /**
   * Giữ câu trả lời của mọi handshake tới sau lời gọi này (vẫn ghi vào `handshakes` ngay). Trả về
   * hàm thả: gửi các câu trả lời đang giữ theo thứ tự rồi trở lại trả lời ngay như bình thường.
   */
  holdHandshakes(): () => void;
  /** Chờ tới khi có ít nhất `n` handshake; trả về handshake thứ n. */
  waitForHandshake(n: number): Promise<Handshake>;
  /** Chờ tới khi có ít nhất `n` kết nối thành công (sự kiện `connection` phía server). */
  waitForConnections(n: number): Promise<void>;
  /** Chờ tới khi có ít nhất `n` socket đã ngắt phía server. */
  waitForDisconnects(n: number): Promise<void>;
  /** Chờ tới khi server đã nhận ít nhất `n` `chat:send`. */
  waitForChatSends(n: number): Promise<void>;
  /** Chờ tới khi server đã nhận ít nhất `n` `chat:typing`. */
  waitForTypings(n: number): Promise<void>;
  emitToAll<E extends ServerEventName>(
    event: E,
    envelope: ServerEnvelope<ServerEventPayloads[E]>,
  ): void;
  kickAll(): void;
  stop(): Promise<void>;
  restart(): Promise<void>;
  close(): Promise<void>;
};

const okReply: ChatSendReply = (payload) => ({ ok: true, data: messageFrom(payload) });

export async function startTestServer(options: { tokens?: string[] } = {}): Promise<TestServer> {
  const validTokens = new Set(options.tokens ?? []);
  const handshakes: Handshake[] = [];
  const chatSends: ChatSendPayload[] = [];
  const typings: ChatTypingPayload[] = [];
  let handshakeError: string | null = null;
  let kickOnConnect = false;
  /** `null` = trả lời handshake ngay; mảng = đang giữ các câu trả lời này (holdHandshakes). */
  let heldReplies: Array<() => void> | null = null;
  let connections = 0;
  let disconnects = 0;
  let chatSendReply: ChatSendReply = okReply;
  const changed = new EventEmitter();
  let io: TestIo | null = null;
  let port = 0;

  function waitUntil(check: () => boolean, label: string): Promise<void> {
    if (check()) return Promise.resolve();
    let listener: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      listener = () => {
        if (check()) resolve();
      };
      changed.on('change', listener);
    });
    return withTimeout(ready, label).finally(() => {
      if (listener) changed.off('change', listener);
    });
  }

  async function listen(): Promise<void> {
    const httpServer = createServer();
    const server: TestIo = new Server(httpServer, {
      serveClient: false,
      // Ping thưa để không chen vào test dùng fake timers (không test nào tua tới mốc này).
      pingInterval: 60_000,
      pingTimeout: 60_000,
    });
    server.use((socket, next) => {
      const auth: unknown = socket.handshake.auth;
      const token =
        typeof auth === 'object' && auth !== null && 'token' in auth ? auth.token : undefined;
      const reply = (error: Error | undefined): void => {
        if (heldReplies === null) next(error);
        else heldReplies.push(() => next(error));
      };
      if (handshakeError !== null) {
        handshakes.push({ token, accepted: false });
        changed.emit('change');
        reply(new Error(handshakeError));
        return;
      }
      const accepted = typeof token === 'string' && validTokens.has(token);
      handshakes.push({ token, accepted });
      changed.emit('change');
      reply(accepted ? undefined : new Error('UNAUTHORIZED'));
    });
    server.on('connection', (socket) => {
      connections += 1;
      changed.emit('change');
      socket.on('disconnect', () => {
        disconnects += 1;
        changed.emit('change');
      });
      socket.on('chat:send', (payload, ack) => {
        chatSends.push(payload);
        changed.emit('change');
        if (chatSendReply) ack(chatSendReply(payload));
      });
      socket.on('chat:typing', (payload) => {
        typings.push(payload);
        changed.emit('change');
      });
      if (kickOnConnect) socket.disconnect(true);
    });
    await new Promise<void>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, '127.0.0.1', () => {
        httpServer.off('error', reject);
        resolve();
      });
    });
    port = (httpServer.address() as AddressInfo).port;
    io = server;
  }

  function emitToAll<E extends ServerEventName>(
    event: E,
    envelope: ServerEnvelope<ServerEventPayloads[E]>,
  ): void {
    if (!io) throw new Error('server đang tắt');
    const args = [envelope] as Parameters<ServerToClientEvents[E]>;
    io.emit(event, ...args);
  }

  async function stop(): Promise<void> {
    const server = io;
    io = null;
    // `io.close()` đóng cả HTTP server và chờ nó đóng xong, nên `restart()` dùng lại được cổng.
    if (server) await server.close();
  }

  await listen();

  return {
    url: `http://127.0.0.1:${String(port)}`,
    handshakes,
    chatSends,
    typings,
    accept: (token) => {
      validTokens.add(token);
    },
    revoke: (token) => {
      validTokens.delete(token);
    },
    setChatSendReply: (reply) => {
      chatSendReply = reply;
    },
    setHandshakeError: (message) => {
      handshakeError = message;
    },
    setKickOnConnect: (on) => {
      kickOnConnect = on;
    },
    holdHandshakes: () => {
      heldReplies ??= [];
      return () => {
        const held = heldReplies ?? [];
        heldReplies = null;
        for (const send of held) send();
      };
    },
    waitForHandshake: async (n) => {
      await waitUntil(() => handshakes.length >= n, `server nhận handshake thứ ${String(n)}`);
      const handshake = handshakes[n - 1];
      if (!handshake) throw new Error(`không có handshake thứ ${String(n)}`);
      return handshake;
    },
    waitForConnections: (n) => waitUntil(() => connections >= n, `server có ${String(n)} kết nối`),
    waitForDisconnects: (n) =>
      waitUntil(() => disconnects >= n, `server thấy ${String(n)} lần ngắt`),
    waitForChatSends: (n) =>
      waitUntil(() => chatSends.length >= n, `server nhận ${String(n)} chat:send`),
    waitForTypings: (n) =>
      waitUntil(() => typings.length >= n, `server nhận ${String(n)} chat:typing`),
    emitToAll,
    kickAll: () => {
      if (!io) throw new Error('server đang tắt');
      io.disconnectSockets(true);
    },
    stop,
    restart: async () => {
      if (io) throw new Error('server đang chạy');
      await listen();
    },
    close: stop,
  };
}
