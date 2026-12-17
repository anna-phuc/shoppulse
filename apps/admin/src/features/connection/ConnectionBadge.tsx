'use client';

import { Button, Space, Tag } from 'antd';

import { socketConnect } from '@/socket/socketActions';
import { useAppDispatch, useAppSelector } from '@/store/hooks';

import { selectConnection } from './connectionSlice';

/**
 * Huy hiệu kết nối realtime: xanh "Live", vàng "Đang kết nối lại (lần N)…" ("Đang kết nối lại…"
 * khi chưa có lần thử nào), đỏ "Mất kết nối" +
 * "Thử lại". `aria-live="polite"`: trình đọc màn hình báo khi trạng thái đổi, không cắt lời.
 */
export function ConnectionBadge() {
  const { status, attempt } = useAppSelector(selectConnection);
  const dispatch = useAppDispatch();

  const content = (() => {
    switch (status) {
      case 'connected':
        return <Tag color="success">Live</Tag>;
      case 'reconnecting':
        // attempt 0: client tự ngắt rồi nối lại mà chưa qua backoff của Manager (giả lập mất mạng,
        // T16), chưa có "lần" nào để đếm.
        return (
          <Tag color="warning">
            {attempt > 0 ? `Đang kết nối lại (lần ${String(attempt)})…` : 'Đang kết nối lại…'}
          </Tag>
        );
      case 'connecting':
        return <Tag color="warning">Đang kết nối…</Tag>;
      case 'offline':
        return (
          <Space size={4}>
            <Tag color="error">Mất kết nối</Tag>
            <Button
              size="small"
              onClick={() => {
                dispatch(socketConnect());
              }}
            >
              Thử lại
            </Button>
          </Space>
        );
      case 'idle':
        return null;
    }
  })();

  return (
    <span aria-live="polite" data-status={status}>
      {content}
    </span>
  );
}
