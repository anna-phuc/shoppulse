'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useRef, useState } from 'react';

import {
  DEFAULT_ORDER_FILTERS,
  orderFiltersToParams,
  parseOrderFilters,
  type OrderFilters,
} from './orderFilters';

export type FilterPatch = Partial<Omit<OrderFilters, 'page' | 'pageSize'>>;

/** Lệnh `replace` đã gửi nhưng URL chưa đổi theo: `search` là query mới, `stale` là các query cũ. */
type PendingReplace = { search: string; stale: readonly string[] };

/**
 * Bộ lọc màn Orders nằm trên URL (F5, gửi link vẫn giữ). Mọi thay đổi bộ lọc dùng
 * `router.replace`: gõ tìm kiếm hay đổi trang không tạo thêm mục lịch sử.
 *
 * Drawer `?order=<id>`: mở trong app bằng `push` (Back đóng Drawer). Đóng bằng nút X:
 * - nếu Drawer được mở bằng `push` và URL nền vẫn đúng như lúc mở → `router.back()`, để sau đó
 *   bấm Back không quay lại URL có `?order=`;
 * - còn lại (vào thẳng bằng link có `?order=`, F5) → `replace` bỏ `?order=`.
 *
 * `router.replace` của Next là điều hướng bất đồng bộ (chờ RSC của trang): trong lúc chờ,
 * `useSearchParams` vẫn trả URL cũ. Hook nhớ URL vừa yêu cầu và dùng nó cho tới khi URL thật bắt
 * kịp, để hai thao tác liên tiếp (chọn 2 trạng thái) cộng dồn thay vì thao tác sau đè thao tác trước.
 */
export function useOrderFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const urlSearch = useSearchParams().toString();
  const [pending, setPending] = useState<PendingReplace | null>(null);
  // URL đã bắt kịp, hoặc đã sang nơi khác (Back, link): URL thắng, bỏ giá trị đang chờ.
  if (pending && !pending.stale.includes(urlSearch)) setPending(null);
  const search = pending && pending.stale.includes(urlSearch) ? pending.search : urlSearch;
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const filters = useMemo(() => parseOrderFilters(params), [params]);
  const openOrderId = params.get('order');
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
      const url = urlFor(next, orderId);
      const nextSearch = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
      // Các URL "chưa bắt kịp": URL hiện tại và mọi URL đã yêu cầu mà chưa tới.
      const stale =
        pending && pending.stale.includes(urlSearch)
          ? [...pending.stale, pending.search]
          : [urlSearch];
      setPending({ search: nextSearch, stale: stale.filter((value) => value !== nextSearch) });
      router.replace(url, { scroll: false });
    },
    [pending, router, setPending, urlFor, urlSearch],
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
