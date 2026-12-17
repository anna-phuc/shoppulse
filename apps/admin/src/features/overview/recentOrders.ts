import { useGetOrdersQuery } from '@/features/orders/ordersApi';
import { DEFAULT_ORDER_FILTERS, type OrderFilters } from '@/features/orders/orderFilters';

/** Số đơn của live feed. */
export const RECENT_ORDERS_LIMIT = 10;

/**
 * Live feed = entry `getOrders` trang 1, không lọc, mới nhất trước, cỡ 10 (D-055). Listener orders
 * của T11 đã chèn đơn mới vào đầu entry này, cắt còn `pageSize`, bỏ đơn trùng và gộp
 * `order:updated` theo `version` (D-053), nên feed không cần slice hay listener riêng.
 */
export const RECENT_ORDERS_ARGS: OrderFilters = {
  ...DEFAULT_ORDER_FILTERS,
  pageSize: RECENT_ORDERS_LIMIT,
};

export function useRecentOrders() {
  return useGetOrdersQuery(RECENT_ORDERS_ARGS);
}
