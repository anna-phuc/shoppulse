'use client';

import { useCallback, useEffect, useRef } from 'react';

import { socketEmit } from '@/socket/socketActions';
import { useAppDispatch } from '@/store/hooks';

/** Gửi `isTyping: true` tối đa một lần mỗi khoảng này khi đang gõ (< `TYPING_TIMEOUT_MS` của khách). */
export const TYPING_THROTTLE_MS = 2000;
/** Ngừng gõ quá khoảng này → gửi `isTyping: false`. */
export const TYPING_IDLE_MS = 3000;

type EmitterState = {
  /** Đang báo "đang gõ" cho hội thoại này (đã gửi `true`, chưa gửi `false`). */
  active: boolean;
  lastTrueAt: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
};

/**
 * `chat:typing` của admin cho một hội thoại (T15):
 * - gõ (nội dung khác rỗng) → `true`, throttle cạnh đầu 2 giây, không có cạnh sau;
 * - ngừng gõ 3 giây, xoá hết nội dung, hoặc gửi tin → `false` (chỉ khi đang báo `true`);
 * - đổi hội thoại hoặc unmount → `false` cho hội thoại cũ nếu đang báo, và huỷ hẹn giờ.
 * Hẹn giờ nằm trong ref của hook, nên rời trang không để lại timer nào.
 */
export function useTypingEmitter(conversationId: string) {
  const dispatch = useAppDispatch();
  const state = useRef<EmitterState>({ active: false, lastTrueAt: 0, idleTimer: null });

  const emit = useCallback(
    (isTyping: boolean) => {
      dispatch(socketEmit({ event: 'chat:typing', payload: { conversationId, isTyping } }));
    },
    [dispatch, conversationId],
  );

  const stop = useCallback(() => {
    const current = state.current;
    if (current.idleTimer !== null) {
      clearTimeout(current.idleTimer);
      current.idleTimer = null;
    }
    if (current.active) {
      current.active = false;
      emit(false);
    }
  }, [emit]);

  useEffect(() => stop, [stop]);

  const onTextChange = useCallback(
    (text: string) => {
      if (text.trim() === '') {
        stop();
        return;
      }
      const current = state.current;
      const now = Date.now();
      if (!current.active || now - current.lastTrueAt >= TYPING_THROTTLE_MS) {
        current.active = true;
        current.lastTrueAt = now;
        emit(true);
      }
      if (current.idleTimer !== null) clearTimeout(current.idleTimer);
      current.idleTimer = setTimeout(() => {
        current.idleTimer = null;
        stop();
      }, TYPING_IDLE_MS);
    },
    [emit, stop],
  );

  return { onTextChange, onSent: stop };
}
