import type { Order, OrderListItem } from '@shoppulse/shared-types';

/**
 * Bản tới có mới hơn bản đang giữ không. So **chặt** (như listener Admin, D-053): server tăng `version` đúng
 * 1 mỗi lần sửa (D-023), nên cùng version là cùng dữ liệu; bản cũ hơn (đến sai thứ tự) bị bỏ.
 */
export function isNewer(incoming: Order, current: Order): boolean {
  return incoming.version > current.version;
}

/**
 * Gộp trường của `Order` vào bản đang giữ thay vì thay cả object (D-108): chi tiết đơn (`OrderDetail`) giữ
 * `customer` mà `order:updated` không mang.
 */
export function mergeOrder<T extends Order>(current: T, incoming: Order): T {
  return { ...current, ...incoming };
}

/** `order:created` mang `OrderListItem` (D-108); Portal chỉ cần phần `Order`. */
export function orderFromCreated(payload: OrderListItem): Order {
  const { customerName: _customerName, ...order } = payload;
  return order;
}

/** Thứ tự của `GET /me/orders`: `createdAt` giảm dần, rồi `id` giảm dần. Âm → `a` đứng trước `b`. */
export function compareNewestFirst(a: Order, b: Order): number {
  const byTime = Date.parse(b.createdAt) - Date.parse(a.createdAt);
  if (byTime !== 0) return byTime;
  if (a.id === b.id) return 0;
  return a.id > b.id ? -1 : 1;
}
