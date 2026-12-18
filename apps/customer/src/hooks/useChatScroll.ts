'use client';

import { useCallback, useLayoutEffect, useRef, useState, type UIEvent } from 'react';

/** Cách đỉnh ít hơn khoảng này thì tải trang tin cũ hơn. */
export const LOAD_OLDER_THRESHOLD_PX = 120;
/** Cách đáy không quá khoảng này vẫn coi là "đang ở đáy". */
export const AT_BOTTOM_TOLERANCE_PX = 48;

type Options = {
  /** Key của tin cũ nhất đang hiện (`null` khi chưa có tin). Đổi = vừa chèn tin cũ lên đầu. */
  oldestKey: string | null;
  /** Key của tin mới nhất. Đổi = có tin mới ở cuối. */
  newestKey: string | null;
  /** Tin mới nhất là tin khách vừa gửi (luôn cuộn xuống). */
  newestIsOwn: boolean;
  canLoadOlder: boolean;
  loadOlder: () => unknown;
};

type Memory = {
  initialized: boolean;
  atBottom: boolean;
  scrollHeight: number;
  oldestKey: string | null;
  newestKey: string | null;
  loadingOlder: boolean;
};

/**
 * Cuộn của khung chat, viết lại theo Admin T15 (D-057; không import chéo app). Component dùng hook này
 * mount khi widget mở, nên mỗi lần mở là bắt đầu lại (xuống đáy).
 *
 * - Lần đầu có tin → xuống đáy.
 * - Tin cũ chèn lên đầu (`oldestKey` đổi) → `scrollTop += scrollHeight − scrollHeight của commit
 *   trước`, chạy trước paint: tin đang nhìn giữ nguyên chỗ. Mốc lấy ở commit trước (không phải lúc
 *   gọi tải), nên tin mới thêm ở cuối trong lúc chờ không làm sai phần bù. Container phải có
 *   `overflow-anchor: none`, nếu không Chrome/Firefox tự bù thêm một lần nữa.
 * - Tin mới ở cuối: đang ở đáy, hoặc là tin của chính khách → xuống đáy; đang đọc tin cũ → không
 *   giật, hiện nút "Có tin mới".
 */
export function useChatScroll({
  oldestKey,
  newestKey,
  newestIsOwn,
  canLoadOlder,
  loadOlder,
}: Options) {
  const containerRef = useRef<HTMLDivElement>(null);
  const memory = useRef<Memory>({
    initialized: false,
    atBottom: true,
    scrollHeight: 0,
    oldestKey: null,
    newestKey: null,
    loadingOlder: false,
  });
  const [atBottom, setAtBottom] = useState(true);
  /** Tin mới nhất lúc người dùng còn ở đáy (hoặc vừa rời đáy). */
  const [seenNewestKey, setSeenNewestKey] = useState<string | null>(null);

  // Chạy sau **mọi** commit: `scrollHeight` của commit trước phải luôn mới.
  useLayoutEffect(() => {
    const element = containerRef.current;
    const state = memory.current;
    if (!element) return;
    if (!state.initialized) {
      if (newestKey !== null) {
        element.scrollTop = element.scrollHeight;
        state.initialized = true;
      }
    } else {
      if (state.oldestKey !== null && oldestKey !== state.oldestKey) {
        element.scrollTop += element.scrollHeight - state.scrollHeight;
      }
      if (newestKey !== state.newestKey && (state.atBottom || newestIsOwn)) {
        element.scrollTop = element.scrollHeight;
        state.atBottom = true;
      }
    }
    state.scrollHeight = element.scrollHeight;
    state.oldestKey = oldestKey;
    state.newestKey = newestKey;
  });

  const onScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const element = event.currentTarget;
      const state = memory.current;
      const bottom =
        element.scrollHeight - element.scrollTop - element.clientHeight <= AT_BOTTOM_TOLERANCE_PX;
      // Ở đáy, hoặc vừa rời đáy: mọi tin tới lúc này coi như đã thấy.
      if (bottom || state.atBottom) setSeenNewestKey(newestKey);
      state.atBottom = bottom;
      setAtBottom(bottom);
      if (element.scrollTop < LOAD_OLDER_THRESHOLD_PX && canLoadOlder && !state.loadingOlder) {
        state.loadingOlder = true;
        void Promise.resolve(loadOlder()).finally(() => {
          state.loadingOlder = false;
        });
      }
    },
    [newestKey, canLoadOlder, loadOlder],
  );

  const scrollToBottom = useCallback(() => {
    const element = containerRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    memory.current.atBottom = true;
    setAtBottom(true);
    setSeenNewestKey(newestKey);
  }, [newestKey]);

  return {
    containerRef,
    onScroll,
    scrollToBottom,
    showNewMessages: !atBottom && newestKey !== null && newestKey !== seenNewestKey,
  };
}
