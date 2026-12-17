import { ordersQuerySchema, type OrdersQuery } from '@shoppulse/shared-types';

/** Bộ lọc của màn Orders = query `GET /orders` đã ép kiểu (D-014). */
export type OrderFilters = OrdersQuery;

export const DEFAULT_ORDER_FILTERS: OrderFilters = ordersQuerySchema.parse({});

const fields = ordersQuerySchema.shape;

function pick<T>(
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  raw: unknown,
  fallback: T,
): T {
  const result = schema.safeParse(raw);
  return result.success ? result.data : fallback;
}

/**
 * Đọc bộ lọc từ URL. Parse **từng field**: field nào sai (URL sửa tay, link cũ) thì chỉ field đó
 * về mặc định, các field còn lại giữ nguyên; không bao giờ ném lỗi. `from > to` → bỏ cả hai.
 */
export function parseOrderFilters(params: URLSearchParams): OrderFilters {
  const one = (key: string) => params.get(key) ?? undefined;
  const statuses = params.getAll('status');
  const filters: OrderFilters = {
    page: pick(fields.page, one('page'), DEFAULT_ORDER_FILTERS.page),
    pageSize: pick(fields.pageSize, one('pageSize'), DEFAULT_ORDER_FILTERS.pageSize),
    status: pick(fields.status, statuses.length > 0 ? statuses : undefined, undefined),
    q: pick(fields.q, one('q'), undefined),
    customerId: pick(fields.customerId, one('customerId'), undefined),
    from: pick(fields.from, one('from'), undefined),
    to: pick(fields.to, one('to'), undefined),
    sort: pick(fields.sort, one('sort'), DEFAULT_ORDER_FILTERS.sort),
  };
  if (filters.from && filters.to && filters.from > filters.to) {
    return { ...filters, from: undefined, to: undefined };
  }
  return filters;
}

/**
 * Query string chuẩn của bộ lọc: bỏ giá trị mặc định, `status` nối bằng dấu phẩy (D-014). Dùng cho
 * cả URL của trang lẫn request `GET /orders`, nên URL gọn và cache key ổn định.
 */
export function orderFiltersToParams(filters: OrderFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.page !== DEFAULT_ORDER_FILTERS.page) params.set('page', String(filters.page));
  if (filters.pageSize !== DEFAULT_ORDER_FILTERS.pageSize) {
    params.set('pageSize', String(filters.pageSize));
  }
  if (filters.status && filters.status.length > 0) params.set('status', filters.status.join(','));
  if (filters.q) params.set('q', filters.q);
  if (filters.customerId) params.set('customerId', filters.customerId);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.sort !== DEFAULT_ORDER_FILTERS.sort) params.set('sort', filters.sort);
  return params;
}

/**
 * Có bộ lọc dữ liệu nào đang bật (không tính trang, cỡ trang, sắp xếp). `customerId` không có ô
 * nhập nhưng vẫn tính: nút "Xoá lọc" bật để bỏ nó, và bảng không còn là bảng "mới nhất".
 */
export function hasActiveFilters(filters: OrderFilters): boolean {
  return Boolean(
    (filters.status && filters.status.length > 0) ||
    filters.q ||
    filters.customerId ||
    filters.from ||
    filters.to,
  );
}
