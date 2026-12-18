/**
 * Quan sát WebSocket của Socket.IO trong trang. Client chỉ dùng transport `websocket` (realtime-client),
 * nên mọi gói Socket.IO đi qua đây. Dùng để khẳng định **đường đi** khi mất mạng: socket cũ đóng thật,
 * có socket mới và nó gửi `sync:since` (D-052), không chỉ "kết quả cuối có đúng".
 */
import type { Page, WebSocket } from '@playwright/test';

import { expect } from './fixtures.ts';

export const isRealtimeSocket = (ws: WebSocket) => ws.url().includes('/socket.io/');

export type ObservedSocket = {
  ws: WebSocket;
  sent: string[];
  received: string[];
  isClosed: () => boolean;
};

/**
 * WebSocket realtime **kế tiếp** mà trang mở. Gọi trước hành động làm trang mở socket. Frame gửi đi và
 * nhận về được ghi lại ngay từ lúc socket được tạo (trong predicate, cùng lượt với sự kiện), nên không lỡ frame
 * nào gửi sớm.
 */
export async function nextRealtimeSocket(page: Page): Promise<ObservedSocket> {
  const sent: string[] = [];
  const received: string[] = [];
  let closed = false;
  const ws = await page.waitForEvent('websocket', {
    predicate: (candidate) => {
      if (!isRealtimeSocket(candidate)) return false;
      candidate.on('framesent', (frame) => {
        if (typeof frame.payload === 'string') sent.push(frame.payload);
      });
      candidate.on('framereceived', (frame) => {
        if (typeof frame.payload === 'string') received.push(frame.payload);
      });
      candidate.on('close', () => {
        closed = true;
      });
      return true;
    },
  });
  return { ws, sent, received, isClosed: () => closed };
}

/**
 * Chờ socket đã đóng. Lưu ý (D-122): khi context đang `setOffline(true)`, Chromium không báo `close` của
 * socket mà trang đã tự đóng (bắt tay đóng không đi được); sự kiện tới sau khi online lại. Vì vậy test
 * kiểm điều này **sau** `setOffline(false)`.
 */
export async function expectClosed(socket: ObservedSocket): Promise<void> {
  await expect.poll(socket.isClosed, { message: 'socket cũ phải đóng' }).toBe(true);
}

/** Chờ socket đã gửi gói sự kiện Socket.IO tên `event` (`42["sync:since",…]`, có thể kèm ack id). */
export async function expectEmitted(socket: ObservedSocket, event: string): Promise<void> {
  const marker = `["${event}"`;
  await expect
    .poll(() => socket.sent.some((payload) => payload.includes(marker)), {
      message: `socket phải gửi "${event}"`,
    })
    .toBe(true);
}
