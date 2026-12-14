import { ROOMS } from '@shoppulse/shared-types';

import type { TypedServer, TypedSocket } from './io.js';
import type { RealtimePublisher } from './publisher.js';

/**
 * `presence:admins { online }` tới room `customers` khi số admin kết nối đổi giữa 0 và > 0.
 * Đếm bằng chính room `admins` của adapter (nhiều tab của một admin vẫn tính đúng).
 */
export function createPresence(io: TypedServer, publisher: RealtimePublisher) {
  const adminCount = (): number => io.of('/').adapter.rooms.get(ROOMS.admins)?.size ?? 0;

  return {
    /** Gọi sau khi socket đã vào room. */
    onConnect(socket: TypedSocket): void {
      if (socket.data.user.role === 'admin') {
        if (adminCount() === 1) {
          publisher.emitEphemeral(
            'presence:admins',
            { rooms: [ROOMS.customers] },
            { online: true },
          );
        }
        return;
      }
      // Khách mới kết nối nhận trạng thái hiện tại ngay.
      publisher.emitEphemeral(
        'presence:admins',
        { rooms: [socket.id] },
        { online: adminCount() > 0 },
      );
    },

    /** Gọi ở sự kiện `disconnect` (socket đã rời mọi room). */
    onDisconnect(socket: TypedSocket): void {
      if (socket.data.user.role === 'admin' && adminCount() === 0) {
        publisher.emitEphemeral('presence:admins', { rooms: [ROOMS.customers] }, { online: false });
      }
    },
  };
}
