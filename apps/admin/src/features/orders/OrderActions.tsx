'use client';

import { nextStatuses, type Order, type OrderStatus } from '@shoppulse/shared-types';
import { App, Button, Flex, Popconfirm } from 'antd';

import { ORDER_STATUS_LABEL } from '@/shared/orderStatus';
import { useAppDispatch } from '@/store/hooks';

import { readApiError } from './apiError';
import { reloadOrder, useUpdateOrderStatusMutation } from './ordersApi';
import { TRANSITION_ACTION_LABEL } from './statusActions';

export const CONFLICT_MESSAGE = 'Đơn vừa được người khác cập nhật';

/** Nút chuyển trạng thái: **chỉ** các trạng thái trong `nextStatuses`; huỷ phải xác nhận. */
export function OrderActions({
  order,
}: {
  order: Pick<Order, 'id' | 'code' | 'status' | 'version'>;
}) {
  const { message } = App.useApp();
  const dispatch = useAppDispatch();
  const [updateStatus, { isLoading }] = useUpdateOrderStatusMutation();
  const targets = nextStatuses(order.status);
  if (targets.length === 0) return null;

  async function change(to: OrderStatus) {
    try {
      await updateStatus({ id: order.id, to, version: order.version }).unwrap();
      void message.success(`Đơn ${order.code}: ${ORDER_STATUS_LABEL[to]}`);
    } catch (error) {
      const { status, message: serverMessage } = readApiError(error);
      if (status === 409) {
        void message.warning(CONFLICT_MESSAGE);
        // Chỉ tải lại đơn này (và vá dòng của nó trong bảng), không tải lại cả bảng.
        await dispatch(reloadOrder(order.id));
      } else if (status === 422) {
        void message.error(serverMessage ?? 'Không thể chuyển sang trạng thái này');
      } else {
        void message.error(serverMessage ?? 'Không cập nhật được đơn hàng. Vui lòng thử lại.');
      }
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
            onConfirm={() => {
              void change(to);
            }}
          >
            <Button danger disabled={isLoading}>
              {TRANSITION_ACTION_LABEL[to]}
            </Button>
          </Popconfirm>
        ) : (
          <Button key={to} type="primary" loading={isLoading} onClick={() => void change(to)}>
            {TRANSITION_ACTION_LABEL[to]}
          </Button>
        ),
      )}
    </Flex>
  );
}
