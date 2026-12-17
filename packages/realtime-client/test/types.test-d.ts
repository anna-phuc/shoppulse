import type {
  AckResult,
  ChatSendPayload,
  KpiSnapshot,
  Message,
  Order,
  ServerEnvelope,
  SyncSinceResult,
} from '@shoppulse/shared-types';
import { io } from 'socket.io-client';
import { describe, expectTypeOf, it } from 'vitest';

import {
  RealtimeClient,
  type AckEvents,
  type ConnectionStatus,
  type NoAckEvents,
  type RealtimeClientOptions,
} from '../src';

// Chỉ kiểm tra kiểu: file này không chạy lúc runtime.
declare const client: RealtimeClient;
declare const options: RealtimeClientOptions;
declare const sendPayload: ChatSendPayload;

describe('9. on()', () => {
  it("on('order:updated', h) → h nhận ServerEnvelope<Order>", () => {
    client.on('order:updated', (envelope) => {
      expectTypeOf(envelope).toEqualTypeOf<ServerEnvelope<Order>>();
    });
    client.on('kpi:tick', (envelope) => {
      expectTypeOf(envelope.payload).toEqualTypeOf<KpiSnapshot>();
    });
  });

  it('trả về hàm huỷ', () => {
    expectTypeOf(client.on('chat:message', () => undefined)).toEqualTypeOf<() => void>();
  });

  it('từ chối sự kiện lạ và handler sai kiểu', () => {
    // @ts-expect-error 'order:deleted' không phải sự kiện server → client
    client.on('order:deleted', () => undefined);
    // @ts-expect-error handler của order:updated nhận ServerEnvelope<Order>, không phải Message
    client.on('order:updated', (envelope: ServerEnvelope<Message>) => envelope);
  });
});

describe('9. emitWithAck() và emit()', () => {
  it("emitWithAck('chat:send', ...) → Promise<AckResult<Message>>", () => {
    expectTypeOf(client.emitWithAck('chat:send', sendPayload)).toEqualTypeOf<
      Promise<AckResult<Message>>
    >();
  });

  it('kiểu ack theo từng sự kiện', () => {
    expectTypeOf(
      client.emitWithAck('order:updateStatus', { orderId: 'ord_1', to: 'confirmed', version: 1 }),
    ).toEqualTypeOf<Promise<AckResult<Order>>>();
    expectTypeOf(client.emitWithAck('sync:since', { lastSeq: 0 })).toEqualTypeOf<
      Promise<AckResult<SyncSinceResult>>
    >();
  });

  it('chia đúng sự kiện có ack / không ack', () => {
    expectTypeOf<AckEvents>().toEqualTypeOf<'order:updateStatus' | 'chat:send' | 'sync:since'>();
    expectTypeOf<NoAckEvents>().toEqualTypeOf<'chat:typing' | 'chat:read'>();
    expectTypeOf(client.emit('chat:typing', { conversationId: 'c', isTyping: true })).toBeVoid();
  });

  it('từ chối gọi sai loại và payload sai', () => {
    // @ts-expect-error chat:send có ack, phải dùng emitWithAck
    client.emit('chat:send', sendPayload);
    // @ts-expect-error chat:typing không có ack, phải dùng emit
    void client.emitWithAck('chat:typing', { conversationId: 'c', isTyping: true });
    // @ts-expect-error payload chat:typing thiếu isTyping
    client.emit('chat:typing', { conversationId: 'c' });
  });
});

describe('9. trạng thái và constructor', () => {
  it('status, attempt, onStatusChange', () => {
    expectTypeOf(client.status).toEqualTypeOf<ConnectionStatus>();
    expectTypeOf(client.attempt).toEqualTypeOf<number>();
    expectTypeOf(client.onStatusChange)
      .parameter(0)
      .toEqualTypeOf<(status: ConnectionStatus, attempt: number) => void>();
  });

  it('constructor nhận io thật làm ioFactory', () => {
    expectTypeOf(RealtimeClient).toBeConstructibleWith(options);
    expectTypeOf(RealtimeClient).toBeConstructibleWith(options, io);
  });
});
