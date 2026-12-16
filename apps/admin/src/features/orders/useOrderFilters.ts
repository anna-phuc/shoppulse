'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useRef } from 'react';

import {
  DEFAULT_ORDER_FILTERS,
  orderFiltersToParams,
  parseOrderFilters,
  type OrderFilters,
} from './orderFilters';

export type FilterPatch = Partial<Omit<OrderFilters, 'page' | 'pageSize'>>;

/**
 * Bộ lọc màn Orders nằm trên URL (F5, gửi link vẫn giữ). Mọi thay đổi bộ lọc dùng
 * `router.replace`: gõ tìm kiếm hay đổi trang không tạo thêm mục lịch sử.
 *
 * Drawer `?order=<id>`: mở trong app bằng `push` (Back đóng Drawer). Đóng bằng nút X:
 * - nếu Drawer được mở bằng `push` và URL nền vẫn đúng như lúc mở → `router.back()`, để sau đó
 *   bấm Back không quay lại URL có `?order=`;
 * - còn lại (vào thẳng bằng link có `?order=`, F5) → `replace` bỏ `?order=`.
 */
export function useOrderFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseOrderFilters(searchParams), [searchParams]);
  const openOrderId = searchParams.get('order');
  /** URL nền (không có `?order=`) tại lúc Drawer được mở bằng `push`; `null` nếu không phải. */
  const pushedFrom = useRef<string | null>(null);

  const urlFor = useCallback(
    (next: OrderFilters, orderId: string | null) => {
      const params = orderFiltersToParams(next);
      if (orderId) params.set('order', orderId);
      const query = params.toString();
      return query ? `${pathname}?${query}` : pathname;
    },
    [pathname],
  );

  const replace = useCallback(
    (next: OrderFilters, orderId: string | null) => {
      router.replace(urlFor(next, orderId), { scroll: false });
    },
    [router, urlFor],
  );

  /** Đổi bộ lọc hoặc sắp xếp → về trang 1. */
  const setFilters = useCallback(
    (patch: FilterPatch) => {
      replace({ ...filters, ...patch, page: 1 }, openOrderId);
    },
    [filters, openOrderId, replace],
  );

  /** Đổi trang; đổi cỡ trang thì về trang 1. */
  const setPage = useCallback(
    (page: number, pageSize: number) => {
      replace(
        { ...filters, pageSize, page: pageSize === filters.pageSize ? page : 1 },
        openOrderId,
      );
    },
    [filters, openOrderId, replace],
  );

  /** Bỏ trạng thái, tìm kiếm, khoảng ngày; giữ sắp xếp và cỡ trang. */
  const clearFilters = useCallback(() => {
    replace(
      { ...DEFAULT_ORDER_FILTERS, sort: filters.sort, pageSize: filters.pageSize },
      openOrderId,
    );
  }, [filters.pageSize, filters.sort, openOrderId, replace]);

  const openOrder = useCallback(
    (id: string) => {
      if (id === openOrderId) return;
      if (openOrderId) {
        // Đang mở đơn khác: đổi tại chỗ, giữ nguyên số mục lịch sử.
        replace(filters, id);
        return;
      }
      pushedFrom.current = urlFor(filters, null);
      router.push(urlFor(filters, id), { scroll: false });
    },
    [filters, openOrderId, replace, router, urlFor],
  );

  const closeOrder = useCallback(() => {
    const base = urlFor(filters, null);
    const openedInApp = pushedFrom.current === base;
    pushedFrom.current = null;
    if (openedInApp) router.back();
    else router.replace(base, { scroll: false });
  }, [filters, router, urlFor]);

  return { filters, openOrderId, setFilters, setPage, clearFilters, openOrder, closeOrder };
}
