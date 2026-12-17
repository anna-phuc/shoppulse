import type { AckResult, ServerToClientEvents } from '@shoppulse/shared-types';
import type { io } from 'socket.io-client';

import type {
  AckData,
  AckEvents,
  ConnectionStatus,
  EmitPayload,
  NoAckEvents,
  RealtimeClientOptions,
  ServerEventHandler,
} from './types';

/**
 * CHỈ LÀ KHAI BÁO (phiên viết test T09): đủ để test biên dịch, chưa có cài đặt.
 * `declare class` không sinh JavaScript, nên lúc chạy `RealtimeClient` chưa tồn tại và mọi
 * test đều đỏ. Phiên viết code thay bằng class thật, giữ nguyên chữ ký dưới đây.
 */
export declare class RealtimeClient {
  constructor(opts: RealtimeClientOptions, ioFactory?: typeof io);
  connect(): void;
  disconnect(): void;
  get status(): ConnectionStatus;
  /** Số lần thử lại hiện tại, 0 khi `connected`. */
  get attempt(): number;
  /** Chỉ gọi khi status hoặc attempt đổi, không gọi lúc đăng ký (D-050). */
  onStatusChange(cb: (status: ConnectionStatus, attempt: number) => void): () => void;
  on<E extends keyof ServerToClientEvents>(event: E, handler: ServerEventHandler<E>): () => void;
  emit<E extends NoAckEvents>(event: E, payload: EmitPayload<E>): void;
  emitWithAck<E extends AckEvents>(
    event: E,
    payload: EmitPayload<E>,
  ): Promise<AckResult<AckData<E>>>;
}
