'use client';

import { addListener } from '@reduxjs/toolkit';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { activeNavHref } from '@/features/layout/navItems';
import { eventsReceived } from '@/socket/socketActions';
import type { AppDispatch, RootState } from '@/store';
import { useAppDispatch } from '@/store/hooks';

import { cachedOrderVersions, createOrderAnnouncer } from './orderAnnouncements';
import styles from './OrderLiveRegion.module.css';

const addAppListener = addListener.withTypes<RootState, AppDispatch>();

/** Trang có live region đơn hàng: Overview (feed) và Orders (bảng, kể cả khi Drawer đang mở). */
export const ORDER_ANNOUNCEMENT_PAGES: readonly string[] = ['/admin', '/admin/orders'];

type Announcement = { id: number; text: string };

/**
 * Live region polite cho đơn mới và đổi trạng thái tới qua realtime (D-125). Một node duy nhất trong
 * AdminShell, ngoài mọi `RenderCounter`: text là state cục bộ, chỉ component này render lại.
 *
 * - Luôn có trong DOM (live region phải có trước khi nội dung đổi), kể cả ở trang không báo.
 * - Mỗi câu là một node mới (`key` tăng dần): câu giống câu trước vẫn được đọc.
 * - Rời Overview/Orders: gỡ listener, huỷ hẹn giờ, xoá text (quay lại không đọc câu cũ).
 */
export function OrderLiveRegion() {
  const pathname = usePathname();
  const href = activeNavHref(pathname);
  const active = href !== undefined && ORDER_ANNOUNCEMENT_PAGES.includes(href);
  const dispatch = useAppDispatch();
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);

  useEffect(() => {
    if (!active) return;
    const announcer = createOrderAnnouncer({
      announce: (text) => {
        setAnnouncement((previous) => ({ id: (previous?.id ?? 0) + 1, text }));
      },
    });
    const unsubscribe = dispatch(
      addAppListener({
        actionCreator: eventsReceived,
        effect: (action, listenerApi) => {
          // State trước lô: listener vá cache (D-053) đã ghi version mới khi effect này chạy.
          const original = listenerApi.getOriginalState();
          announcer.receive(action.payload.events, () => cachedOrderVersions(original));
        },
      }),
    );
    return () => {
      unsubscribe();
      announcer.dispose();
      setAnnouncement(null);
    };
  }, [active, dispatch]);

  return (
    <div className={styles.region} aria-live="polite" aria-atomic="true" data-testid="order-live">
      {announcement ? <span key={announcement.id}>{announcement.text}</span> : null}
    </div>
  );
}
