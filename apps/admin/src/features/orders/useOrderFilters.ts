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
 * Bản vá, hoặc hàm tính bản vá từ bộ lọc **đang có trên URL** (vd. thêm/bớt một trạng thái). Hàm trả
 * `null` = không đổi gì: không ghi URL, không về trang 1 (ô tìm kiếm gửi lại đúng giá trị đang có, D-129).
 */
export type FilterUpdate = FilterPatch | ((current: OrderFilters) => FilterPatch | null);

/**
 * URL hiện tại của trình duyệt. `history.pushState`/`replaceState` đổi `window.location` ngay,
 * còn `useSearchParams` của Next cập nhật trong một Transition (trễ một nhịp render), nên handler
 * đọc từ đây: hai thao tác liên tiếp (chọn 2 trạng thái) cộng dồn, thao tác sau không đè thao tác trước.
 */
function locationNow(): { filters: OrderFilters; orderId: string | null } {
  const params = new URLSearchParams(window.location.search);
  return { filters: parseOrderFilters(params), orderId: params.get('order') };
}

/**
 * Bộ lọc màn Orders nằm trên URL (F5, gửi link vẫn giữ).
 *
 * Đổi URL bằng History API của trình duyệt, Next đồng bộ `usePathname`/`useSearchParams` theo
 * (docs Next 16 "Linking and Navigating" › Native History API). Khác `router.replace`, không có
 * điều hướng của Next nên không gọi server lấy RSC: màn này lấy dữ liệu ở client, RSC không đổi.
 * - Bộ lọc, trang, sắp xếp: `replaceState`. Gõ tìm kiếm hay đổi trang không thêm mục lịch sử.
 * - Mở Drawer `?order=<id>`: `pushState`, để Back của trình duyệt đóng Drawer.
 * - Đóng Drawer bằng X: mở trong app bằng `pushState` và URL nền vẫn như lúc mở → `router.back()`
 *   (sau đó Back không quay lại URL có `?order=`); còn lại (vào thẳng bằng link, F5) →
 *   `replaceState` bỏ `?order=`.
 */
export function useOrderFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseOrderFilters(searchParams), [searchParams]);
  const openOrderId = searchParams.get('order');
  /** URL nền (không có `?order=`) tại lúc Drawer được mở bằng `pushState`; `null` nếu không phải. */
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

  const replaceUrl = useCallback(
    (next: OrderFilters, orderId: string | null) => {
      window.history.replaceState(null, '', urlFor(next, orderId));
    },
    [urlFor],
  );

  /**
   * Đổi bộ lọc hoặc sắp xếp → về trang 1. Giữ Drawer đang mở. Trả `true` nếu đã ghi URL, `false` nếu
   * hàm cập nhật trả `null`.
   */
  const setFilters = useCallback(
    (update: FilterUpdate): boolean => {
      const { filters: current, orderId } = locationNow();
      const patch = typeof update === 'function' ? update(current) : update;
      if (patch === null) return false;
      replaceUrl({ ...current, ...patch, page: 1 }, orderId);
      return true;
    },
    [replaceUrl],
  );

  /** Đổi trang; đổi cỡ trang thì về trang 1. */
  const setPage = useCallback(
    (page: number, pageSize: number) => {
      const { filters: current, orderId } = locationNow();
      replaceUrl({ ...current, pageSize, page: pageSize === current.pageSize ? page : 1 }, orderId);
    },
    [replaceUrl],
  );

  /** Bỏ trạng thái, tìm kiếm, khoảng ngày; giữ sắp xếp và cỡ trang. */
  const clearFilters = useCallback(() => {
    const { filters: current, orderId } = locationNow();
    replaceUrl(
      { ...DEFAULT_ORDER_FILTERS, sort: current.sort, pageSize: current.pageSize },
      orderId,
    );
  }, [replaceUrl]);

  /**
   * Về bảng "mới nhất" (banner đơn mới): trang 1, bỏ lọc, sort mới nhất; giữ cỡ trang và Drawer
   * đang mở. Trả bộ lọc vừa ghi lên URL để caller tải lại đúng bảng đó.
   */
  const showNewest = useCallback((): OrderFilters => {
    const { filters: current, orderId } = locationNow();
    const next = { ...DEFAULT_ORDER_FILTERS, pageSize: current.pageSize };
    replaceUrl(next, orderId);
    return next;
  }, [replaceUrl]);

  const openOrder = useCallback(
    (id: string) => {
      const { filters: current, orderId } = locationNow();
      if (id === orderId) return;
      if (orderId) {
        // Đang mở đơn khác: đổi tại chỗ, giữ nguyên số mục lịch sử.
        replaceUrl(current, id);
        return;
      }
      pushedFrom.current = urlFor(current, null);
      window.history.pushState(null, '', urlFor(current, id));
    },
    [replaceUrl, urlFor],
  );

  const closeOrder = useCallback(() => {
    const { filters: current } = locationNow();
    const base = urlFor(current, null);
    const openedInApp = pushedFrom.current === base;
    pushedFrom.current = null;
    if (openedInApp) router.back();
    else window.history.replaceState(null, '', base);
  }, [router, urlFor]);

  return {
    filters,
    openOrderId,
    setFilters,
    setPage,
    clearFilters,
    showNewest,
    openOrder,
    closeOrder,
  };
}
