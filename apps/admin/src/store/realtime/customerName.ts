import type { Order } from '@shoppulse/shared-types';

import { ordersApi } from '@/features/orders/ordersApi';
import type { RootState } from '@/store';

/**
 * Tên khách cho dòng đơn vừa tạo. Payload `order:created` là `Order`, không có `customerName`
 * (SPEC), nên tra theo `customerId` trong các cache đang có (trang `getOrders`, chi tiết
 * `getOrder`). Không thấy → `''` (bảng hiện "—" tới lần tải lại sau).
 *
 * Mọi chỗ cần tên đều đi qua hàm này: nếu sau này payload có sẵn tên thì chỉ sửa ở đây.
 */
export function customerNameFor(order: Order, state: RootState): string {
  for (const entry of ordersApi.util.selectEntriesForEndpoint(state, 'getOrders')) {
    const row = entry.data?.items.find(
      (item) => item.customerId === order.customerId && item.customerName !== '',
    );
    if (row) return row.customerName;
  }
  for (const entry of ordersApi.util.selectEntriesForEndpoint(state, 'getOrder')) {
    if (entry.data?.customer.id === order.customerId) return entry.data.customer.name;
  }
  return '';
}
