'use client';

import type { MeOrdersResponse, Order, OrderGroup } from '@shoppulse/shared-types';
import { useCallback, useEffect, useReducer } from 'react';

import { useAuthSession } from '@/contexts/AuthContext';

import {
  initialMyOrdersState,
  myOrdersReducer,
  type MyOrderItem,
  type MyOrdersStatus,
} from './myOrdersReducer';
import { orderFromCreated } from './orderEvents';
import { requestJson } from './requestJson';
import { useReconnected, useResyncRequired, useSocketEvent } from './useSocketEvent';

export type MyOrdersView = {
  status: MyOrdersStatus;
  items: readonly MyOrderItem[];
  truncated: boolean;
  /** Đang tải lại nền (resync, "Thử lại" sau lỗi nền) trong khi vẫn hiện danh sách. */
  refreshing: boolean;
  backgroundError: boolean;
  /** Đơn mới vừa chèn bằng `order:created`, cho live region. */
  lastCreated: Order | null;
  retry: () => void;
  /** UI gọi khi hiệu ứng rời của một đơn `leaving` chạy xong. */
  markExited: (id: string) => void;
};

/**
 * Đơn của khách theo nhóm/tab (SPEC "Kiến trúc state": dữ liệu đơn nằm trong hook của trang, không trong
 * Context – D-107). Tải `GET /me/orders?group=` rồi vá bằng `order:updated`/`order:created`; resync → tải lại.
 *
 * - Đổi `group` → effect cũ `abort()` request đang bay; reducer còn bỏ kết quả có khoá `{group, reload}`
 *   khác (phòng thủ).
 * - Lần render ngay sau khi đổi `group` đã là `loading` (suy ra lúc render), nên không có khung hình nào hiện
 *   đơn của tab cũ dưới tab mới.
 * - Sự kiện tới trong lúc request chạy được giữ và phát lại lên ảnh chụp (hold-and-replay, D-120).
 */
export function useMyOrders(group: OrderGroup): MyOrdersView {
  const { apiFetch } = useAuthSession();
  const [state, dispatch] = useReducer(myOrdersReducer, group, initialMyOrdersState);
  const reload = state.reload;

  useEffect(() => {
    const controller = new AbortController();
    dispatch({ type: 'requestStarted', group, reload });
    void requestJson<MeOrdersResponse>(
      apiFetch,
      `/me/orders?group=${group}`,
      controller.signal,
    ).then((result) => {
      if (result.kind === 'aborted' || controller.signal.aborted) return;
      dispatch(
        result.kind === 'ok'
          ? { type: 'loaded', group, reload, data: result.data }
          : { type: 'failed', group, reload },
      );
    });
    return () => {
      controller.abort();
    };
  }, [apiFetch, group, reload]);

  useSocketEvent('order:updated', ({ payload }) => {
    dispatch({ type: 'event', event: { kind: 'updated', order: payload } });
  });
  useSocketEvent('order:created', ({ payload }) => {
    dispatch({ type: 'event', event: { kind: 'created', order: orderFromCreated(payload) } });
  });
  useResyncRequired(() => {
    dispatch({ type: 'reloadRequested' });
  });
  // D-123: lần tải đầu lỗi (offline, server đang ngủ) → socket nối lại thì tự tải lại như "Thử lại". Đã có danh
  // sách (kể cả lỗi tải lại nền) hoặc đang tải thì không dispatch, nên không có lần render nào.
  useReconnected(() => {
    if (state.group === group && state.status === 'error') dispatch({ type: 'reloadRequested' });
  });

  const retry = useCallback(() => {
    dispatch({ type: 'reloadRequested' });
  }, []);
  const markExited = useCallback((id: string) => {
    dispatch({ type: 'exitDone', id });
  }, []);

  if (state.group !== group) {
    // Vừa đổi tab, effect chưa chạy: dữ liệu trong state là của tab cũ.
    return {
      status: 'loading',
      items: [],
      truncated: false,
      refreshing: false,
      backgroundError: false,
      lastCreated: null,
      retry,
      markExited,
    };
  }
  return {
    status: state.status,
    items: state.items,
    truncated: state.truncated,
    refreshing: state.inFlight && state.status === 'ready',
    backgroundError: state.backgroundError,
    lastCreated: state.lastCreated,
    retry,
    markExited,
  };
}
