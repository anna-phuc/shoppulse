'use client';

import Button from '@mui/material/Button';
import Snackbar, { type SnackbarCloseReason } from '@mui/material/Snackbar';
import type { Order, OrderStatus } from '@shoppulse/shared-types';
import { useRouter } from 'next/navigation';
import { useReducer, useRef, type SyntheticEvent } from 'react';

import { useT } from '@/contexts/LocaleContext';
import { useSocketEvent } from '@/hooks/useSocketEvent';

import { STATUS_META } from './statusMeta';

/** Mỗi thông báo hiện 4 giây (T18.md). */
export const SNACKBAR_MS = 4_000;

export type OrderNotice = {
  key: string;
  id: string;
  code: string;
  status: OrderStatus;
  version: number;
};

export type NoticeState = {
  /** `queue[0]` là thông báo đang hiện (hoặc đang chạy hiệu ứng đóng); phần còn lại chờ. */
  queue: readonly OrderNotice[];
  open: boolean;
};

export type NoticeAction =
  { type: 'received'; notice: OrderNotice } | { type: 'closed' } | { type: 'exited' };

export const initialNoticeState: NoticeState = { queue: [], open: false };

/**
 * Hàng đợi Snackbar: luôn một cái một lúc (mẫu "consecutive snackbars" của MUI). Thông báo **chưa hiện** của
 * cùng một đơn được thay bằng bản mới nhất ngay tại chỗ (bản cũ đã lỗi thời; burst không làm hàng đợi dài
 * theo số lần đổi của một đơn). Thông báo đang hiện/đang đóng không bị đụng.
 */
export function noticeReducer(state: NoticeState, action: NoticeAction): NoticeState {
  switch (action.type) {
    case 'received': {
      const { notice } = action;
      if (state.queue.length === 0) return { queue: [notice], open: true };
      const waiting = state.queue.findIndex((item, index) => index > 0 && item.id === notice.id);
      if (waiting !== -1) {
        return {
          ...state,
          queue: state.queue.map((item, index) => (index === waiting ? notice : item)),
        };
      }
      return { ...state, queue: [...state.queue, notice] };
    }
    case 'closed':
      return state.open ? { ...state, open: false } : state;
    case 'exited': {
      const queue = state.queue.slice(1);
      return { queue, open: queue.length > 0 };
    }
  }
}

function noticeOf(order: Order): OrderNotice {
  return {
    key: `${order.id}:${order.version}`,
    id: order.id,
    code: order.code,
    status: order.status,
    version: order.version,
  };
}

/**
 * `order:updated` của đơn mình, ở bất kỳ trang nào (gắn trong AppShell) → "Đơn #SP1024 đã chuyển sang Đang
 * giao" + "Xem". Bỏ bản có `version` không mới hơn bản đã báo của cùng đơn (sự kiện đến sai thứ tự).
 */
export function OrderUpdatesSnackbar() {
  const t = useT();
  const router = useRouter();
  const [state, dispatch] = useReducer(noticeReducer, initialNoticeState);
  // Version đã báo theo đơn: chỉ đọc/ghi trong handler, không ảnh hưởng render.
  const notified = useRef(new Map<string, number>());

  useSocketEvent('order:updated', ({ payload }) => {
    const last = notified.current.get(payload.id);
    if (last !== undefined && payload.version <= last) return;
    notified.current.set(payload.id, payload.version);
    dispatch({ type: 'received', notice: noticeOf(payload) });
  });

  const current = state.queue[0];
  const onClose = (_event: SyntheticEvent | Event, reason?: SnackbarCloseReason) => {
    // Bấm ra ngoài không đóng: thông báo tự hết sau 4 giây hoặc khi bấm "Xem".
    if (reason === 'clickaway') return;
    dispatch({ type: 'closed' });
  };

  return (
    <Snackbar
      key={current?.key}
      open={state.open && current !== undefined}
      autoHideDuration={SNACKBAR_MS}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      message={
        current
          ? t('orders.snackbar.updated', {
              code: current.code,
              status: t(STATUS_META[current.status].label),
            })
          : undefined
      }
      action={
        current ? (
          <Button
            color="inherit"
            size="small"
            onClick={() => {
              dispatch({ type: 'closed' });
              router.push(`/orders/${encodeURIComponent(current.id)}`);
            }}
          >
            {t('orders.snackbar.view')}
          </Button>
        ) : undefined
      }
      slotProps={{
        transition: {
          onExited: () => {
            dispatch({ type: 'exited' });
          },
        },
        // Thông báo lịch sự (polite), không cắt ngang trình đọc màn hình như `alert`.
        content: { role: 'status' },
      }}
      // Trên màn nhỏ nằm trên BottomNavigation (56 px + safe area) và trên Fab chat (56 px, cách 16 px), không che
      // điều hướng hay Fab (T19, D-121).
      sx={{
        bottom: {
          xs: 'calc(64px + 56px + 16px + env(safe-area-inset-bottom))',
          sm: 'calc(64px + 56px + 16px + env(safe-area-inset-bottom))',
          md: 24,
        },
      }}
    />
  );
}
