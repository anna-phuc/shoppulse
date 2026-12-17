import type { Order } from '@shoppulse/shared-types';

import { DEFAULT_ORDER_FILTERS, hasActiveFilters, type OrderFilters } from './orderFilters';

/** Ngày theo giờ Việt Nam (`YYYY-MM-DD`), cùng cách server lọc `from`/`to` (D-102). */
const vnDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function vnDateOf(iso: string): string {
  return vnDateFormat.format(new Date(iso));
}

/**
 * Bảng với bộ lọc `args` có hiện đơn vừa tạo ở đầu trang không: trang 1, sort mới nhất, và bộ lọc
 * (khách, trạng thái, ngày) khớp đơn. Có `q` → coi là không khớp: server tìm `q` theo `nameSearch` đã chuẩn hoá (D-024) và
 * theo mã; chép lại cách so đó ở client dễ lệch, nên báo bằng banner thay vì chèn có thể sai.
 */
export function acceptsNewOrder(args: OrderFilters, order: Order): boolean {
  if (args.page !== 1 || args.sort !== 'createdAt:desc') return false;
  if (args.q) return false;
  // OrderFilters = OrdersQuery: bảng lọc theo khách thì không chèn đơn của khách khác (D-111).
  if (args.customerId && args.customerId !== order.customerId) return false;
  if (args.status && args.status.length > 0 && !args.status.includes(order.status)) return false;
  if (args.from || args.to) {
    const day = vnDateOf(order.createdAt);
    if (args.from && day < args.from) return false;
    if (args.to && day > args.to) return false;
  }
  return true;
}

/** Trang 1, không lọc, sort mới nhất (cỡ trang tuỳ ý): xem được mọi đơn mới ngay khi tới. */
export function isNewestView(args: OrderFilters): boolean {
  return args.page === 1 && args.sort === DEFAULT_ORDER_FILTERS.sort && !hasActiveFilters(args);
}
