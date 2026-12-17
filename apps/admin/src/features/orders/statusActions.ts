import type { OrderStatus } from '@shoppulse/shared-types';

/** Chữ trên nút chuyển sang trạng thái đích. */
export const TRANSITION_ACTION_LABEL: Record<OrderStatus, string> = {
  pending: 'Chờ xác nhận',
  confirmed: 'Xác nhận',
  packing: 'Đóng gói',
  shipping: 'Giao hàng',
  delivered: 'Hoàn tất',
  cancelled: 'Huỷ',
};

/** Tiến trình bình thường của một đơn (không gồm `cancelled`). */
export const ORDER_FLOW: readonly OrderStatus[] = [
  'pending',
  'confirmed',
  'packing',
  'shipping',
  'delivered',
];
