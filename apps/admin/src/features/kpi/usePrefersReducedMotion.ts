import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', onChange);
  return () => {
    media.removeEventListener('change', onChange);
  };
}

const getSnapshot = () => window.matchMedia(QUERY).matches;
/** Server không biết tuỳ chọn của người dùng: render như có hiệu ứng, client sửa sau khi hydrate. */
const getServerSnapshot = () => false;

/** Người dùng bật "giảm chuyển động" trong hệ điều hành. Đổi tuỳ chọn khi trang đang mở cũng theo. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
