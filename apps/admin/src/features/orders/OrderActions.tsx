'use client';

import { nextStatuses, type Order, type OrderStatus } from '@shoppulse/shared-types';
import { App, Button, Flex, Popconfirm } from 'antd';

import { ORDER_STATUS_LABEL } from '@/shared/orderStatus';

import { isAckTimeout, readApiError } from './apiError';
import type { SavingFlag } from './orderRows';
import { useUpdateOrderStatusMutation } from './ordersApi';
import { TRANSITION_ACTION_LABEL } from './statusActions';

/** Cảnh báo khi server trả `CONFLICT`: cache đã được ghi bản mới nhất (D-054). */
export const conflictMessage = (code: string) =>
  `Đơn ${code} vừa được cập nhật bởi người khác. Đã tải trạng thái mới nhất.`;

export const ACK_TIMEOUT_MESSAGE = 'Không có phản hồi, vui lòng thử lại';

/**
 * Nút chuyển trạng thái: **chỉ** các trạng thái trong `nextStatuses`; huỷ phải xác nhận.
 * Đổi trạng thái là optimistic (T12): cache và hoàn tác nằm ở `ordersApi`, ở đây chỉ báo kết quả.
 * Đơn đang chờ server (`saving`) → mọi nút disable, không gửi lần hai.
 */
export function OrderActions({
  order,
}: {
  order: Pick<Order, 'id' | 'code' | 'status' | 'version'> & SavingFlag;
}) {
  const { message } = App.useApp();
  const [updateStatus, { isLoading }] = useUpdateOrderStatusMutation();
  const targets = nextStatuses(order.status);
  if (targets.length === 0) return null;
  const busy = isLoading || order.saving === true;

  async function change(to: OrderStatus) {
    try {
      await updateStatus({ id: order.id, to, version: order.version }).unwrap();
      void message.success(`Đơn ${order.code}: ${ORDER_STATUS_LABEL[to]}`);
    } catch (error) {
      const failure = readApiError(error);
      if (failure.code === 'CONFLICT') void message.warning(conflictMessage(order.code));
      else if (isAckTimeout(failure)) void message.error(ACK_TIMEOUT_MESSAGE);
      else if (failure.code === 'INVALID_TRANSITION')
        void message.error(failure.message ?? 'Không thể chuyển sang trạng thái này');
      else void message.error(failure.message ?? 'Không cập nhật được đơn hàng. Vui lòng thử lại.');
    }
  }

  return (
    <Flex gap={8} wrap>
      {targets.map((to) =>
        to === 'cancelled' ? (
          <Popconfirm
            key={to}
            title={`Huỷ đơn ${order.code}?`}
            description="Đơn đã huỷ không thể khôi phục."
            okText="Huỷ đơn"
            cancelText="Không"
            okButtonProps={{ danger: true }}
            disabled={busy}
            onConfirm={() => {
              void change(to);
            }}
          >
            <Button danger disabled={busy}>
              {TRANSITION_ACTION_LABEL[to]}
            </Button>
          </Popconfirm>
        ) : (
          <Button key={to} type="primary" disabled={busy} onClick={() => void change(to)}>
            {TRANSITION_ACTION_LABEL[to]}
          </Button>
        ),
      )}
    </Flex>
  );
}
