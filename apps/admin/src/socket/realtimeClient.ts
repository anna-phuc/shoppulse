import {
  RealtimeClient,
  type AckData,
  type AckEvents,
  type EmitPayload,
  type NoAckEvents,
  type RealtimeClientOptions,
} from '@shoppulse/realtime-client';
import type { AckResult } from '@shoppulse/shared-types';

/** Phần của `RealtimeClient` Admin dùng; test thay bằng client giả cùng interface. */
export type RealtimeClientLike = Pick<
  RealtimeClient,
  | 'connect'
  | 'disconnect'
  | 'onStatusChange'
  | 'onBatch'
  | 'onResyncRequired'
  | 'emit'
  | 'emitWithAck'
  | 'setBatchWindow'
  | 'simulateOffline'
>;

export type CreateRealtimeClient = (options: RealtimeClientOptions) => RealtimeClientLike;

/** Factory mặc định. Tách thành module riêng để `src/test/setup.ts` thay bằng client giả. */
export const createRealtimeClient: CreateRealtimeClient = (options) => new RealtimeClient(options);

/** Sự kiện có ack mà app được gửi (`sync:since` do client tự lo). */
export type AppAckEvent = Exclude<AckEvents, 'sync:since'>;

export type EmitRequest = {
  [E in AppAckEvent]: { event: E; payload: EmitPayload<E> };
}[AppAckEvent];

/**
 * Một sự kiện không ack (`chat:typing`, `chat:read`) cho action `socket/emit`. Client bỏ tin khi
 * không kết nối (D-050), nên không có kết quả để chờ.
 */
export type NoAckRequest = {
  [E in NoAckEvents]: { event: E; payload: EmitPayload<E> };
}[NoAckEvents];

/** Một lời gọi có ack của sự kiện `E`: kiểu payload và ack suy từ hợp đồng của realtime-client. */
export type EmitRequestOf<E extends AppAckEvent> = { event: E; payload: EmitPayload<E> };

/**
 * Cổng tới client mà middleware giữ, cho thunk `socket/emitWithAck` và `emitAck` (qua `extra`).
 * Generic theo sự kiện: gửi `order:updateStatus` thì ack có kiểu `AckResult<Order>`.
 */
export type RealtimePort = {
  emitWithAck<E extends AppAckEvent>(request: EmitRequestOf<E>): Promise<AckResult<AckData<E>>>;
};

export type RealtimeExtra = { realtime: RealtimePort };
