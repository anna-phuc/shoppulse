import type { OrderStatus } from '@shoppulse/shared-types';

/** Nhãn hiển thị của trạng thái đơn (chữ trên UI, không phải hợp đồng dữ liệu). */
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  packing: 'Đang đóng gói',
  shipping: 'Đang giao',
  delivered: 'Đã giao',
  cancelled: 'Đã huỷ',
};

/** Màu preset của AntD `Tag` cho từng trạng thái. */
export const ORDER_STATUS_COLOR: Record<OrderStatus, string> = {
  pending: 'gold',
  confirmed: 'blue',
  packing: 'geekblue',
  shipping: 'cyan',
  delivered: 'green',
  cancelled: 'red',
};
