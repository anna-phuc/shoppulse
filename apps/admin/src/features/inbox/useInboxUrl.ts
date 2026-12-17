'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useRef } from 'react';

const PARAM = 'customer';

/** URL hiện tại kèm hoặc bỏ `?customer=`, giữ các tham số khác. */
function urlWith(customerId: string | null): string {
  const params = new URLSearchParams(window.location.search);
  if (customerId === null) params.delete(PARAM);
  else params.set(PARAM, customerId);
  const query = params.toString();
  return query ? `${window.location.pathname}?${query}` : window.location.pathname;
}

/**
 * Hội thoại đang mở nằm trên URL dưới dạng `?customer=<customerId>` (mỗi khách một hội thoại, D-020),
 * cũng là link "Chat với khách" của Drawer đơn hàng. Đổi bằng History API như D-046:
 * - chọn khi chưa mở hội thoại nào → `pushState` (Back của trình duyệt về danh sách);
 * - đang mở mà chọn hội thoại khác → `replaceState` (không chồng lịch sử);
 * - nút quay lại (mobile): đã `pushState` từ đúng URL nền → `router.back()`; vào thẳng bằng link
 *   hoặc F5 → `replaceState` bỏ `?customer=`.
 * Handler đọc `window.location`, không đọc giá trị lúc render (hook của Next trễ một nhịp).
 */
export function useInboxUrl() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const customerId = searchParams.get(PARAM);
  /** URL nền lúc mở hội thoại bằng `pushState`; `null` nếu không phải. */
  const pushedFrom = useRef<string | null>(null);

  const select = useCallback((nextCustomerId: string) => {
    const current = new URLSearchParams(window.location.search).get(PARAM);
    if (current === nextCustomerId) return;
    if (current === null) {
      pushedFrom.current = urlWith(null);
      window.history.pushState(null, '', urlWith(nextCustomerId));
    } else {
      window.history.replaceState(null, '', urlWith(nextCustomerId));
    }
  }, []);

  const back = useCallback(() => {
    const base = urlWith(null);
    if (pushedFrom.current !== null && pushedFrom.current === base) {
      pushedFrom.current = null;
      router.back();
      return;
    }
    pushedFrom.current = null;
    window.history.replaceState(null, '', base);
  }, [router]);

  return { customerId, select, back };
}
