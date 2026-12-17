import type { SyncedEvent } from '@shoppulse/shared-types';

import type { AppNotification } from './notificationsSlice';

/** Mốc thời gian của fixture (giờ server): 10:00 giờ VN ngày 18/12/2026. */
export const T0 = Date.parse('2026-12-18T03:00:00.000Z');

export const isoAt = (offsetMs: number) => new Date(T0 + offsetMs).toISOString();

/** Thông báo sắp hết hàng; `n` quyết định id, chủ thể và thời điểm (n giây sau T0). */
export function lowNotification(
  n: number,
  overrides: Partial<AppNotification> = {},
): AppNotification {
  return {
    id: `inventory_low:${String(n)}`,
    kind: 'inventory_low',
    subject: `p_${String(n)}`,
    title: `Sắp hết hàng: Sản phẩm ${String(n)}`,
    body: 'Còn 3, ngưỡng 10.',
    link: '/admin/inventory?view=low',
    createdAt: isoAt(n * 1000),
    read: false,
    count: 1,
    ...overrides,
  };
}

export function chatNotification(
  messageId: string,
  conversationId: string,
  offsetMs: number,
  overrides: Partial<AppNotification> = {},
): AppNotification {
  return {
    id: `chat:${messageId}`,
    kind: 'chat',
    subject: conversationId,
    title: 'Tin nhắn mới từ Khách',
    body: 'Xin chào',
    link: '/admin/inbox?customer=c_1',
    createdAt: isoAt(offsetMs),
    read: false,
    count: 1,
    ...overrides,
  };
}

let seq = 90_000;

/** `kpi:tick` với `ts` cho trước (giờ server). */
export function kpiTick(ts: string): SyncedEvent {
  seq += 1;
  return {
    event: 'kpi:tick',
    envelope: {
      seq,
      ts,
      payload: { revenue: 0, orders: 0, aov: 0, estimatedProfit: 0, at: ts },
    },
  };
}
