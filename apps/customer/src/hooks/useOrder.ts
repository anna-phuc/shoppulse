'use client';

import type { OrderDetail } from '@shoppulse/shared-types';
import { useCallback, useEffect, useReducer } from 'react';

import { useAuthSession } from '@/contexts/AuthContext';

import { initialOrderState, orderReducer, type OrderStatusView } from './orderReducer';
import { requestJson } from './requestJson';
import { useReconnected, useResyncRequired, useSocketEvent } from './useSocketEvent';

export type OrderView = {
  status: OrderStatusView;
  order: OrderDetail | null;
  /** Khác `null` khi trạng thái vừa đổi qua realtime; dùng làm `key` để chạy lại hiệu ứng. */
  pulse: number | null;
  backgroundError: boolean;
  retry: () => void;
};

/**
 * Một đơn của khách (`GET /orders/:id`), vá bằng `order:updated` của đúng đơn đó; resync → tải lại nền.
 * Cùng khuôn với `useMyOrders`: huỷ request khi đổi `id`, suy ra `loading` lúc render khi `id` vừa đổi,
 * giữ và phát lại sự kiện tới trong lúc tải.
 */
export function useOrder(id: string): OrderView {
  const { apiFetch } = useAuthSession();
  const [state, dispatch] = useReducer(orderReducer, id, initialOrderState);
  const reload = state.reload;

  useEffect(() => {
    const controller = new AbortController();
    dispatch({ type: 'requestStarted', id, reload });
    void requestJson<OrderDetail>(
      apiFetch,
      `/orders/${encodeURIComponent(id)}`,
      controller.signal,
    ).then((result) => {
      if (result.kind === 'aborted' || controller.signal.aborted) return;
      dispatch(
        result.kind === 'ok'
          ? { type: 'loaded', id, reload, order: result.data }
          : { type: 'failed', id, reload, notFound: result.kind === 'notFound' },
      );
    });
    return () => {
      controller.abort();
    };
  }, [apiFetch, id, reload]);

  useSocketEvent('order:updated', ({ payload }) => {
    dispatch({ type: 'updated', order: payload });
  });
  useResyncRequired(() => {
    dispatch({ type: 'reloadRequested' });
  });
  // D-123: lần tải đầu lỗi → socket nối lại thì tự tải lại. `notFound` (404/400) là kết quả, tải lại vô ích.
  useReconnected(() => {
    if (state.id === id && state.status === 'error') dispatch({ type: 'reloadRequested' });
  });

  const retry = useCallback(() => {
    dispatch({ type: 'reloadRequested' });
  }, []);

  if (state.id !== id) {
    return { status: 'loading', order: null, pulse: null, backgroundError: false, retry };
  }
  return {
    status: state.status,
    order: state.order,
    pulse: state.pulse,
    backgroundError: state.backgroundError,
    retry,
  };
}
