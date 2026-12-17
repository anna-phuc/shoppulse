import type { ConnectionStatus } from '@shoppulse/realtime-client';
import type { SyncedEvent } from '@shoppulse/shared-types';
import { createAction } from '@reduxjs/toolkit';

import type { NoAckRequest } from './realtimeClient';

/** Mở kết nối realtime (bỏ qua khi chưa đăng nhập). Tự dispatch khi phiên chuyển sang `authenticated`. */
export const socketConnect = createAction('socket/connect');

/** Đóng kết nối và kết thúc phiên realtime (lastSeq về 0, D-052). Tự dispatch khi đăng xuất. */
export const socketDisconnect = createAction('socket/disconnect');

/**
 * Gửi sự kiện không ack (`chat:typing`, `chat:read`) qua client của middleware (SPEC "Luồng dữ liệu
 * realtime"). Chưa có client hoặc chưa kết nối → tin bị bỏ (D-050), không xếp hàng.
 */
export const socketEmit = createAction<NoAckRequest>('socket/emit');

/**
 * Một lô sự kiện batcher vừa xả (D-106). `receivedAt` đặt lúc tạo action để reducer thuần vẫn biết
 * mốc thời gian (hạn highlight đơn mới) mà không đọc đồng hồ.
 */
export const eventsReceived = createAction('socket/eventsReceived', (events: SyncedEvent[]) => ({
  payload: { events, receivedAt: Date.now() },
}));

export type StatusChange = { status: ConnectionStatus; attempt: number };

/** Trạng thái kết nối đổi; `at` để biết lần `connected` gần nhất. */
export const statusChanged = createAction('socket/statusChanged', (change: StatusChange) => ({
  payload: { ...change, at: Date.now() },
}));

/** `sync:since` không bù được: tải lại dữ liệu qua REST. */
export const resyncRequired = createAction('socket/resyncRequired');

/**
 * Nút demo "Giả lập mất mạng" (T16): middleware gọi `client.simulateOffline(ms)` (D-052). Kết quả
 * thành một trong hai action dưới đây, không trả qua `dispatch`.
 */
export const socketSimulateOffline = createAction<number>('socket/simulateOffline');

/** Client đã bắt đầu giả lập; `endsAt` (giờ client) đặt lúc tạo action để reducer thuần. */
export const simulateOfflineStarted = createAction(
  'socket/simulateOfflineStarted',
  (ms: number) => ({ payload: { ms, endsAt: Date.now() + ms } }),
);

/**
 * Client không giả lập: chưa có client, chưa `connected`, hoặc công cụ demo bị tắt
 * (`NODE_ENV === 'production'` mà không có cờ `NEXT_PUBLIC_DEMO_TOOLS`).
 */
export const simulateOfflineRejected = createAction('socket/simulateOfflineRejected');

/**
 * Đổi cửa sổ batch của client (switch "Batch sự kiện", T16/T21): `LIMITS.BATCH_WINDOW_MS` hoặc 0.
 * Chưa có client thì middleware nhớ giá trị cho client tạo sau.
 */
export const socketSetBatchWindow = createAction<number>('socket/setBatchWindow');

export const socketActions = {
  connect: socketConnect,
  disconnect: socketDisconnect,
  emit: socketEmit,
  eventsReceived,
  statusChanged,
  resyncRequired,
  simulateOffline: socketSimulateOffline,
  simulateOfflineStarted,
  simulateOfflineRejected,
  setBatchWindow: socketSetBatchWindow,
};
