'use client';

import { useEffect } from 'react';

import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { selectAuthStatus, selectRestoreUnavailable } from './authSlice';
import { restoreSession } from './session';

/**
 * Khôi phục phiên từ cookie khi app khởi động, kể cả chuỗi tự thử lại lúc máy chủ đang thức dậy
 * (D-116). Component này giữ chuỗi đó: unmount, hoặc `status` rời `unknown` (`sessionEnded`,
 * `sessionStarted`) thì abort → huỷ hẹn giờ. Hết lượt (`restoreUnavailable`) thì dừng; nút "Thử lại"
 * tắt cờ đó (`sessionRestoreStarted`) và effect chạy một chuỗi mới.
 *
 * StrictMode chạy effect hai lần: lần đầu bị abort ngay trong cleanup, lần thử của nó dùng chung
 * request với lần sau qua refresher (D-104), nên chỉ còn một chuỗi và một request mỗi lần thử.
 */
export function SessionBootstrap() {
  const dispatch = useAppDispatch();
  const status = useAppSelector(selectAuthStatus);
  const unavailable = useAppSelector(selectRestoreUnavailable);

  useEffect(() => {
    if (status !== 'unknown' || unavailable) return;
    const controller = new AbortController();
    void dispatch(restoreSession(controller.signal));
    return () => {
      controller.abort();
    };
  }, [dispatch, status, unavailable]);

  return null;
}
