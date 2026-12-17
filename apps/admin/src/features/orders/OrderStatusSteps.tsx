'use client';

import type { Order } from '@shoppulse/shared-types';
import { Steps, type StepsProps } from 'antd';

import { formatDateTime } from '@/shared/RelativeTime';
import { ORDER_STATUS_LABEL } from '@/shared/orderStatus';

import { ORDER_FLOW } from './statusActions';

/**
 * Tiến trình trạng thái. Đơn đã huỷ: 2 bước "Chờ xác nhận" → "Đã huỷ" (bước lỗi, kèm `updatedAt`).
 * Server không lưu lịch sử trạng thái nên không biết đơn bị huỷ từ bước nào; không suy từ `version`.
 * Thời điểm nằm ở `items.content` (AntD 6 đánh dấu `items.description` là deprecated; rc-steps hiển thị
 * `content ?? description` ở cùng chỗ nên giao diện không đổi).
 */
export function OrderStatusSteps({
  order,
}: {
  order: Pick<Order, 'status' | 'createdAt' | 'updatedAt'>;
}) {
  if (order.status === 'cancelled') {
    return (
      <Steps
        size="small"
        current={1}
        status="error"
        items={[
          { title: ORDER_STATUS_LABEL.pending, content: formatDateTime(order.createdAt) },
          { title: ORDER_STATUS_LABEL.cancelled, content: formatDateTime(order.updatedAt) },
        ]}
      />
    );
  }
  const current = ORDER_FLOW.indexOf(order.status);
  const items: StepsProps['items'] = ORDER_FLOW.map((status, index) => ({
    title: ORDER_STATUS_LABEL[status],
    content:
      index === 0
        ? formatDateTime(order.createdAt)
        : index === current
          ? formatDateTime(order.updatedAt)
          : undefined,
  }));
  return (
    <Steps
      size="small"
      current={current}
      status={order.status === 'delivered' ? 'finish' : 'process'}
      items={items}
    />
  );
}
