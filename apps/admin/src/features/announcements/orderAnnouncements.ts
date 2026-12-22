import type { OrderStatus, SyncedEvent } from '@shoppulse/shared-types';

import { ordersApi } from '@/features/orders/ordersApi';
import { ORDER_STATUS_LABEL } from '@/shared/orderStatus';
import type { RootState } from '@/store';

/**
 * Khoảng cách tối thiểu giữa hai câu của live region (D-125). Câu dài nhất ("12 đơn mới, 3 đơn đổi
 * trạng thái") đọc mất khoảng 2–3 giây ở tốc độ mặc định; 5 giây chừa khoảng nghỉ để hàng đợi polite
 * của trình đọc màn hình không dồn lại. Burst 30 giây → tối đa 7 câu.
 */
export const ANNOUNCE_MIN_INTERVAL_MS = 5_000;

type UpdatedOrder = { code: string; status: OrderStatus; version: number };

/** Thay đổi cộng dồn chờ đọc, theo **đơn** (id), không theo sự kiện. */
export type PendingOrderChanges = {
  created: Set<string>;
  updated: Map<string, UpdatedOrder>;
};

export const emptyOrderChanges = (): PendingOrderChanges => ({
  created: new Set(),
  updated: new Map(),
});

export const hasOrderChanges = (changes: PendingOrderChanges) =>
  changes.created.size > 0 || changes.updated.size > 0;

const hasOrderEvent = (events: readonly SyncedEvent[]) =>
  events.some((item) => item.event === 'order:created' || item.event === 'order:updated');

/**
 * Version lớn nhất của mỗi đơn đang có trong cache `getOrders` (bảng Orders, feed Overview) và
 * `getOrder` (Drawer). Gọi với state **trước** lô (`getOriginalState`), vì listener vá cache đã chạy
 * xong khi listener của live region chạy.
 */
export function cachedOrderVersions(state: RootState): Map<string, number> {
  const versions = new Map<string, number>();
  const keep = (id: string, version: number) => {
    const known = versions.get(id);
    if (known === undefined || version > known) versions.set(id, version);
  };
  for (const entry of ordersApi.util.selectEntriesForEndpoint(state, 'getOrders')) {
    for (const row of entry.data?.items ?? []) keep(row.id, row.version);
  }
  for (const entry of ordersApi.util.selectEntriesForEndpoint(state, 'getOrder')) {
    if (entry.data) keep(entry.data.id, entry.data.version);
  }
  return versions;
}

/**
 * Cộng một lô vào `into`:
 * - `order:created` của đơn chưa có trong cache → đơn mới.
 * - `order:updated` có `version` lớn hơn hẳn bản trong cache → đổi trạng thái. Cùng quy tắc với
 *   listener vá cache (D-053/D-054): sự kiện của chính lần đổi mình vừa làm có version bằng version
 *   tạm (cờ `saving`) hoặc bằng bản ack đã gộp, nên không được đọc lần hai (đã có `message.success`).
 *   Đơn không có trong cache vẫn được đọc.
 * - Đơn đã tính là mới thì không tính thêm là đổi trạng thái; nhiều lần đổi của một đơn tính một,
 *   giữ trạng thái của version cao nhất.
 */
export function collectOrderChanges(
  into: PendingOrderChanges,
  events: readonly SyncedEvent[],
  versionsOf: () => ReadonlyMap<string, number>,
): void {
  if (!hasOrderEvent(events)) return;
  const cached = versionsOf();
  for (const item of events) {
    if (item.event === 'order:created') {
      const { id } = item.envelope.payload;
      if (cached.has(id)) continue;
      into.created.add(id);
      into.updated.delete(id);
    } else if (item.event === 'order:updated') {
      const { id, code, status, version } = item.envelope.payload;
      if (into.created.has(id)) continue;
      const known = cached.get(id);
      if (known !== undefined && version <= known) continue;
      const pending = into.updated.get(id);
      if (pending !== undefined && version <= pending.version) continue;
      into.updated.set(id, { code, status, version });
    }
  }
}

/**
 * Một câu cho các thay đổi cộng dồn. Đúng 1 đơn đổi trạng thái và 0 đơn mới → nói rõ đơn nào và sang
 * trạng thái gì (mã và nhãn như bảng hiển thị); còn lại → câu đếm số.
 */
export function formatOrderAnnouncement(changes: PendingOrderChanges): string | null {
  const created = changes.created.size;
  const updated = changes.updated.size;
  if (created === 0 && updated === 1) {
    const [only] = changes.updated.values();
    if (only) return `Đơn ${only.code} chuyển sang ${ORDER_STATUS_LABEL[only.status]}`;
  }
  const parts: string[] = [];
  if (created > 0) parts.push(`${String(created)} đơn mới`);
  if (updated > 0) parts.push(`${String(updated)} đơn đổi trạng thái`);
  return parts.length > 0 ? parts.join(', ') : null;
}

export type OrderAnnouncerOptions = {
  announce: (text: string) => void;
  /** Tab đang hiện; mặc định đọc `document.visibilityState`. */
  isVisible?: () => boolean;
  minIntervalMs?: number;
};

export type OrderAnnouncer = {
  receive: (events: readonly SyncedEvent[], versionsOf: () => ReadonlyMap<string, number>) => void;
  dispose: () => void;
};

const documentVisible = () => document.visibilityState === 'visible';

/**
 * Gộp và giới hạn tần suất (D-125), không phụ thuộc React:
 * - Cạnh đầu: lô tới khi đã yên ≥ `minIntervalMs` → đọc ngay, một câu cho cả lô.
 * - Cạnh cuối: lô tới trong khoảng chờ → cộng dồn, đọc một câu khi hết khoảng chờ.
 * - Tab ẩn: lô tới lúc ẩn bị bỏ (không cộng dồn); tới hẹn mà tab ẩn → bỏ phần đang chờ. Hiện lại
 *   không tóm tắt.
 */
export function createOrderAnnouncer({
  announce,
  isVisible = documentVisible,
  minIntervalMs = ANNOUNCE_MIN_INTERVAL_MS,
}: OrderAnnouncerOptions): OrderAnnouncer {
  let pending = emptyOrderChanges();
  let lastAnnouncedAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    timer = null;
    const text = formatOrderAnnouncement(pending);
    pending = emptyOrderChanges();
    if (text === null || !isVisible()) return;
    lastAnnouncedAt = Date.now();
    announce(text);
  };

  return {
    receive(events, versionsOf) {
      if (!isVisible()) return;
      collectOrderChanges(pending, events, versionsOf);
      if (timer !== null || !hasOrderChanges(pending)) return;
      const wait = lastAnnouncedAt === null ? 0 : lastAnnouncedAt + minIntervalMs - Date.now();
      if (wait <= 0) flush();
      else timer = setTimeout(flush, wait);
    },
    dispose() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending = emptyOrderChanges();
    },
  };
}
