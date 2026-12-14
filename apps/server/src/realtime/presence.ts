import { ROOMS, type AuthUser } from '@shoppulse/shared-types';

import type { RealtimePublisher } from './publisher.js';

/** Thời gian chờ trước khi báo admin offline, để admin F5 không làm khách thấy nháy (D-034). */
export const PRESENCE_OFFLINE_DELAY_MS = 3_000;

/** Phần của socket mà presence cần (socket thật thoả mãn; test dùng object đơn giản). */
export type PresenceSocket = { id: string; data: { user: Pick<AuthUser, 'role'> } };

export type PresenceOptions = {
  /** Số socket đang ở room `admins`. */
  adminCount: () => number;
  publisher: Pick<RealtimePublisher, 'emitEphemeral'>;
  offlineDelayMs?: number;
};

/**
 * `presence:admins { online }` tới room `customers` khi số admin kết nối đổi giữa 0 và > 0.
 * - `online: true` phát ngay khi từ 0 lên 1 admin.
 * - Admin cuối rời → hẹn giờ `offlineDelayMs` rồi mới phát `online: false`. Có admin vào lại
 *   trong lúc chờ → huỷ hẹn giờ, không phát gì (khách chưa từng thấy offline).
 * Khách mới kết nối nhận trạng thái **đã công bố** (trong lúc chờ vẫn là online), nên mọi khách
 * luôn thấy cùng một trạng thái.
 */
export function createPresence({
  adminCount,
  publisher,
  offlineDelayMs = PRESENCE_OFFLINE_DELAY_MS,
}: PresenceOptions) {
  let reportedOnline = false;
  let offlineTimer: ReturnType<typeof setTimeout> | null = null;

  function broadcast(online: boolean): void {
    reportedOnline = online;
    publisher.emitEphemeral('presence:admins', { rooms: [ROOMS.customers] }, { online });
  }

  function cancelOffline(): boolean {
    if (!offlineTimer) return false;
    clearTimeout(offlineTimer);
    offlineTimer = null;
    return true;
  }

  return {
    /** Gọi sau khi socket đã vào room. */
    onConnect(socket: PresenceSocket): void {
      if (socket.data.user.role === 'admin') {
        if (cancelOffline()) return; // F5: khách chưa thấy offline, không cần phát lại online
        if (!reportedOnline) broadcast(true);
        return;
      }
      publisher.emitEphemeral(
        'presence:admins',
        { rooms: [socket.id] },
        { online: reportedOnline },
      );
    },

    /** Gọi ở sự kiện `disconnect` (socket đã rời mọi room). */
    onDisconnect(socket: PresenceSocket): void {
      if (socket.data.user.role !== 'admin' || adminCount() > 0) return;
      if (!reportedOnline || offlineTimer) return;
      offlineTimer = setTimeout(() => {
        offlineTimer = null;
        // Phòng thủ, không đổi hành vi vì kết nối lại luôn huỷ hẹn giờ.
        if (adminCount() === 0) broadcast(false);
      }, offlineDelayMs);
      offlineTimer.unref();
    },

    /** Huỷ hẹn giờ đang chờ (khi đóng server). */
    close(): void {
      cancelOffline();
    },
  };
}

export type Presence = ReturnType<typeof createPresence>;
