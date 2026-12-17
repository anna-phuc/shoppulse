import type {
  Order,
  OrderDetail,
  OrderListItem,
  Paginated,
  SyncedEvent,
} from '@shoppulse/shared-types';
import { createNextState } from '@reduxjs/toolkit';

import { acceptsNewOrder } from '@/features/orders/newOrderMatch';
import type { OrderFilters } from '@/features/orders/orderFilters';

/**
 * Áp một lô sự kiện lên một trang `getOrders`, theo đúng thứ tự trong lô (tạo rồi sửa cùng một
 * đơn trong một lô vẫn đúng). Trả **chính** `page` nếu không có gì đổi.
 * - `order:created`: bảng `args` hiện được đơn mới (`acceptsNewOrder`) và đơn chưa có trong trang
 *   → chèn đầu, cắt cho đủ `pageSize`, `total + 1`. Không khớp → không đụng trang này.
 * - `order:updated`: chỉ vá khi `version` mới hơn bản trong trang (bản đến muộn bị bỏ). Đơn không
 *   còn khớp bộ lọc trạng thái vẫn ở nguyên chỗ (bảng tự làm mờ), không nhảy dòng.
 */
export function patchOrdersPage(
  page: Paginated<OrderListItem>,
  args: OrderFilters,
  events: readonly SyncedEvent[],
  customerNameOf: (order: Order) => string,
): Paginated<OrderListItem> {
  return createNextState(page, (draft) => {
    for (const item of events) {
      if (item.event === 'order:created') {
        const order = item.envelope.payload;
        if (!acceptsNewOrder(args, order)) continue;
        if (draft.items.some((row) => row.id === order.id)) continue;
        draft.items.unshift({ ...order, customerName: customerNameOf(order) });
        if (draft.items.length > args.pageSize) draft.items.length = args.pageSize;
        draft.total += 1;
      } else if (item.event === 'order:updated') {
        const order = item.envelope.payload;
        const row = draft.items.find((candidate) => candidate.id === order.id);
        if (row && order.version > row.version) Object.assign(row, order);
      }
    }
  });
}

/** Vá cache chi tiết của một đơn (giữ `customer`); chỉ nhận bản có `version` mới hơn. */
export function patchOrderDetail(
  detail: OrderDetail,
  events: readonly SyncedEvent[],
): OrderDetail {
  return createNextState(detail, (draft) => {
    for (const item of events) {
      if (item.event !== 'order:updated') continue;
      const order = item.envelope.payload;
      if (order.id === draft.id && order.version > draft.version) Object.assign(draft, order);
    }
  });
}
