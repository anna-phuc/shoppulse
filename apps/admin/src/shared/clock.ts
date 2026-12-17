import { useSyncExternalStore } from 'react';

/** Khoảng cập nhật "x phút trước": đơn vị nhỏ nhất của chữ hiển thị là phút. */
export const CLOCK_TICK_MS = 60_000;

const listeners = new Set<() => void>();
let now = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      for (const notify of listeners) notify();
    }, CLOCK_TICK_MS);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const getSnapshot = () => now;

/**
 * Thời điểm hiện tại (ms), cập nhật mỗi phút. Mọi component dùng chung **một** interval: bảng
 * 100 dòng vẫn chỉ có một bộ đếm; interval dừng khi không còn component nào dùng.
 */
export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
