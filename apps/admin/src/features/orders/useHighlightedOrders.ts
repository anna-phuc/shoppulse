'use client';

import { useEffect } from 'react';

import { useAppDispatch, useAppSelector } from '@/store/hooks';

import {
  highlightsExpired,
  selectHighlightedOrderIds,
  selectNextHighlightExpiry,
} from './newOrdersSlice';

/**
 * id các đơn mới đang được highlight. Một hẹn giờ duy nhất tới mốc hết hạn sớm nhất; hết hạn thì
 * bỏ highlight, CSS transition làm nền nhạt dần (tắt khi `prefers-reduced-motion`).
 */
export function useHighlightedOrders(): ReadonlySet<string> {
  const dispatch = useAppDispatch();
  const ids = useAppSelector(selectHighlightedOrderIds);
  const nextExpiry = useAppSelector(selectNextHighlightExpiry);

  useEffect(() => {
    if (nextExpiry === null) return;
    const timer = setTimeout(
      () => {
        dispatch(highlightsExpired());
      },
      Math.max(0, nextExpiry - Date.now()),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [dispatch, nextExpiry]);

  return ids;
}
