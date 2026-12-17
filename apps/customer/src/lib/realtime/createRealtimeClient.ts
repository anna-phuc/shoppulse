import { RealtimeClient, type RealtimeClientOptions } from '@shoppulse/realtime-client';

/** Phần của `RealtimeClient` mà Customer dùng; test thay bằng client giả cùng interface. */
export type RealtimeClientLike = Pick<
  RealtimeClient,
  'connect' | 'disconnect' | 'onStatusChange' | 'on' | 'onResyncRequired' | 'emit' | 'emitWithAck'
>;

/** Factory mặc định. Module riêng để `src/test/setup.ts` thay bằng client giả. */
export function createRealtimeClient(options: RealtimeClientOptions): RealtimeClientLike {
  return new RealtimeClient(options);
}
