'use client';

import { Alert, Button } from 'antd';

import { useAppSelector } from '@/store/hooks';

import { selectNewOrdersPending } from './newOrdersSlice';

/**
 * "Có N đơn mới · Xem" khi bảng đang xem không hiện được đơn mới (trang khác, đang lọc, sort khác).
 * `role="status"` (không phải `alert` mặc định của Alert): khi burst, số đổi liên tục, trình đọc
 * màn hình chỉ báo lúc rảnh, không cắt lời người dùng.
 */
export function NewOrdersBanner({ onView }: { onView: () => void }) {
  const pending = useAppSelector(selectNewOrdersPending);
  if (pending === 0) return null;
  return (
    <Alert
      role="status"
      type="info"
      showIcon
      style={{ marginBottom: 16 }}
      title={`Có ${String(pending)} đơn mới`}
      action={
        <Button size="small" type="primary" onClick={onView}>
          Xem
        </Button>
      }
    />
  );
}
