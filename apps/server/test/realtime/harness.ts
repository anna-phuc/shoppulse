/**
 * Khung test Socket.IO: server HTTP thật trên cổng ngẫu nhiên + socket.io-client thật.
 * Không dùng sleep: chờ bằng sự kiện có timeout, và dùng "barrier" (một vòng ack trên cùng
 * socket) để khẳng định một sự kiện KHÔNG tới — Socket.IO giữ thứ tự trên một kết nối, nên ack
 * về rồi mà chưa thấy sự kiện thì sự kiện đó không được gửi tới socket này.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type {
  AckCallback,
  AckResult,
  ChatSendPayload,
  ClientToServerEvents,
  Message,
  Order,
  ServerEnvelope,
  ServerEventName,
  ServerEventPayloads,
  ServerToClientEvents,
  SyncSincePayload,
  SyncSinceResult,
  UpdateOrderStatusPayload,
} from '@shoppulse/shared-types';
import { io as connectIo, type Socket } from 'socket.io-client';

import type { AppDeps } from '../../src/app.js';
import type { PrismaClient } from '../../src/db/client.js';
import type { RealtimeOptions } from '../../src/realtime/index.js';
import { orderProfit } from '../../src/modules/orders/order-profit.js';
import { createTestAppParts } from '../setup.js';

export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export type ReceivedEvent = { event: string; envelope: ServerEnvelope<unknown> };

export type TestClient = {
  socket: ClientSocket;
  /** Mọi sự kiện server gửi tới client này, theo thứ tự nhận. */
  received: ReceivedEvent[];
  /** Seq lớn nhất client đã thấy (như realtime-client sẽ lưu). */
  lastSeq(): number;
  /** Các payload của một sự kiện đã nhận. */
  payloads<K extends ServerEventName>(event: K): Array<ServerEventPayloads[K]>;
};

const WAIT_MS = 2_000;

export async function startRealtime(
  prisma: PrismaClient,
  options: { app?: Partial<Omit<AppDeps, 'prisma'>>; realtime?: RealtimeOptions } = {},
) {
  const parts = createTestAppParts(prisma, options.app);
  const httpServer = createServer(parts.app);
  const realtime = parts.attachRealtime(httpServer, {
    kpiIntervalMs: 3_600_000,
    // Hẹn giờ offline ngắn để test presence không phải chờ 3 giây thật; logic chờ có unit test.
    presenceOfflineDelayMs: 50,
    ...options.realtime,
  });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  const url = `http://127.0.0.1:${String(port)}`;
  const clients: ClientSocket[] = [];

  function createClient(token: string | undefined): TestClient {
    const socket: ClientSocket = connectIo(url, {
      auth: token === undefined ? {} : { token },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    clients.push(socket);
    const received: ReceivedEvent[] = [];
    // Gắn ngay khi tạo, trước khi kết nối xong, để không lỡ sự kiện gửi lúc vừa kết nối.
    socket.onAny((event: string, envelope: ServerEnvelope<unknown>) => {
      received.push({ event, envelope });
    });
    return {
      socket,
      received,
      lastSeq: () => Math.max(0, ...received.map((r) => r.envelope.seq)),
      payloads: <K extends ServerEventName>(event: K) =>
        received
          .filter((r) => r.event === event)
          .map((r) => r.envelope.payload as ServerEventPayloads[K]),
    };
  }

  return {
    ...parts,
    url,
    realtime,

    /** Kết nối và chờ `connect`; lỗi handshake → reject với message của server. */
    async connect(token: string): Promise<TestClient> {
      const client = createClient(token);
      await new Promise<void>((resolve, reject) => {
        client.socket.once('connect', () => resolve());
        client.socket.once('connect_error', (error) => reject(error));
      });
      return client;
    },

    /** Kết nối mong bị từ chối; trả message của `connect_error`. */
    async connectError(token: string | undefined): Promise<string> {
      const client = createClient(token);
      return new Promise<string>((resolve, reject) => {
        client.socket.once('connect', () => reject(new Error('kết nối được, mong bị từ chối')));
        client.socket.once('connect_error', (error) => resolve(error.message));
      });
    },

    async close(): Promise<void> {
      for (const socket of clients) socket.disconnect();
      await realtime.close();
    },
  };
}

export type RealtimeHarness = Awaited<ReturnType<typeof startRealtime>>;

/** Chờ sự kiện thoả `match`: lấy luôn nếu đã nhận trước đó, không thì chờ tới (có timeout). */
export function waitFor<K extends ServerEventName>(
  client: TestClient,
  event: K,
  match: (payload: ServerEventPayloads[K]) => boolean = () => true,
): Promise<ServerEnvelope<ServerEventPayloads[K]>> {
  const seen = client.received.find(
    (r) => r.event === event && match(r.envelope.payload as ServerEventPayloads[K]),
  );
  if (seen) return Promise.resolve(seen.envelope as ServerEnvelope<ServerEventPayloads[K]>);
  return waitForNew(client, event, match);
}

/** Chỉ chờ sự kiện tới **sau** lời gọi này (bỏ qua sự kiện đã nhận trước đó). */
export function waitForNew<K extends ServerEventName>(
  client: TestClient,
  event: K,
  match: (payload: ServerEventPayloads[K]) => boolean = () => true,
): Promise<ServerEnvelope<ServerEventPayloads[K]>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.socket.offAny(listener);
      reject(new Error(`không nhận được ${event} sau ${String(WAIT_MS)}ms`));
    }, WAIT_MS);
    const listener = (name: string, envelope: ServerEnvelope<ServerEventPayloads[K]>) => {
      if (name === event && match(envelope.payload)) {
        clearTimeout(timer);
        client.socket.offAny(listener);
        resolve(envelope);
      }
    };
    client.socket.onAny(listener);
  });
}

/** Gửi sự kiện có ack, chờ kết quả (có timeout). Callback có kiểu đầy đủ từ shared-types. */
function withAckTimeout<T>(send: (ack: AckCallback<T>) => void): Promise<AckResult<T>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`không nhận được ack sau ${String(WAIT_MS)}ms`)),
      WAIT_MS,
    );
    send((result) => {
      clearTimeout(timer);
      resolve(result);
    });
  });
}

export const updateStatusAck = (client: TestClient, payload: UpdateOrderStatusPayload) =>
  withAckTimeout<Order>((ack) => client.socket.emit('order:updateStatus', payload, ack));

export const chatSendAck = (client: TestClient, payload: ChatSendPayload) =>
  withAckTimeout<Message>((ack) => client.socket.emit('chat:send', payload, ack));

export const syncAck = (client: TestClient, payload: SyncSincePayload) =>
  withAckTimeout<SyncSinceResult>((ack) => client.socket.emit('sync:since', payload, ack));

/** Barrier: một vòng ack. Sau đó, mọi sự kiện server đã gửi tới socket này đều đã tới. */
export async function barrier(client: TestClient): Promise<void> {
  await syncAck(client, { lastSeq: 0 });
}

/** Chờ socket bị ngắt, trả lý do. */
export function waitForDisconnect(client: TestClient): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('socket không bị ngắt')), WAIT_MS);
    client.socket.once('disconnect', (reason) => {
      clearTimeout(timer);
      resolve(reason);
    });
  });
}

let nextNumber = 7000;

/** Tạo một đơn mới ở `status` cho khách, để mỗi test có đơn riêng. */
export async function createOrder(prisma: PrismaClient, customerId: string, status = 'pending') {
  const product = await prisma.product.findFirstOrThrow();
  nextNumber += 1;
  const line = { price: product.price, cost: product.cost, qty: 1 };
  return prisma.order.create({
    data: {
      number: nextNumber,
      code: `SP${String(nextNumber)}`,
      customerId,
      total: product.price,
      profit: orderProfit([line]),
      status,
      version: 1,
      items: { create: [{ productId: product.id, name: product.name, ...line }] },
    },
  });
}
