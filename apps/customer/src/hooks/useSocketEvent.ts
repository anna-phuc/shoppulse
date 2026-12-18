'use client';

import type { ServerEventHandler } from '@shoppulse/realtime-client';
import type { ServerEnvelope, ServerEventName, ServerEventPayloads } from '@shoppulse/shared-types';
import { useEffect, useLayoutEffect, useRef } from 'react';

import { useSocket } from '@/contexts/SocketContext';

/**
 * Giữ hàm mới nhất trong ref. Ghi trong `useLayoutEffect` (không ghi trong render: luật `react-hooks/refs`)
 * nên luôn mới trước mọi passive effect; sự kiện tới từ timer của batcher, không bao giờ giữa lúc render.
 */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

/**
 * Nghe một sự kiện server → client trong vòng đời component (SPEC "Hook dùng chung").
 * - Đăng ký trong `useEffect`, huỷ khi unmount hoặc đổi `event`.
 * - Handler mới nhất giữ qua ref: component truyền hàm inline (mỗi render một hàm mới) mà **không** đăng ký
 *   lại. Value của `SocketContext` không bao giờ đổi (D-117), nên effect chỉ chạy lại khi đổi `event`.
 */
export function useSocketEvent<E extends ServerEventName>(
  event: E,
  handler: (envelope: ServerEnvelope<ServerEventPayloads[E]>) => void,
): void {
  const socket = useSocket();
  const latest = useLatest(handler);
  useEffect(() => {
    // `ServerEventHandler<E>` là `ServerToClientEvents[E]`: với `E` còn generic, TypeScript không rút gọn được
    // kiểu truy cập theo khoá đó nên không gán được hàm nào vào; với `E` cụ thể hai kiểu là một.
    const listener = ((envelope: ServerEnvelope<ServerEventPayloads[E]>) => {
      latest.current(envelope);
    }) as ServerEventHandler<E>;
    return socket.subscribe(event, listener);
  }, [socket, event, latest]);
}

/**
 * Nghe `resyncRequired`: `sync:since` không lấp được khoảng trống sau khi nối lại, dữ liệu đang hiện có thể
 * đã lỡ sự kiện → tải lại từ REST. Cùng khuôn với `useSocketEvent`.
 */
export function useResyncRequired(handler: () => void): void {
  const socket = useSocket();
  const latest = useLatest(handler);
  useEffect(
    () =>
      socket.subscribeResync(() => {
        latest.current();
      }),
    [socket, latest],
  );
}

/**
 * Nghe "socket vừa chuyển sang `connected`" (lần nối đầu của phiên, sau `offline` hoặc `reconnecting`) để tải lại
 * phần **lỗi lần đầu** (D-123). Đi qua `SocketContext` (value không đổi), không đọc `ConnectionStatusContext`,
 * nên component dùng hook không render lại khi mạng chập chờn (D-117); handler chỉ dispatch khi có phần lỗi.
 */
export function useReconnected(handler: () => void): void {
  const socket = useSocket();
  const latest = useLatest(handler);
  useEffect(
    () =>
      socket.subscribeReconnect(() => {
        latest.current();
      }),
    [socket, latest],
  );
}
