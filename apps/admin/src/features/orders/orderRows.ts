import type { Order, OrderListItem, ServerEventPayloads } from '@shoppulse/shared-types';

/**
 * Payload `order:created` → dòng của bảng Orders. Chỗ **duy nhất** tạo dòng từ sự kiện đơn mới.
 *
 * Tên khách lấy từ chính payload (D-108 đổi payload thành `OrderListItem`). Trước khi hợp đồng đó
 * vào nhánh này, kiểu payload còn là `Order` nên đọc `customerName` qua `in`; server cũ không gửi
 * tên → `''` (bảng hiện "—"). Khi kiểu đã là `OrderListItem`, hàm chỉ còn trả lại payload.
 */
export function orderRowFromCreated(payload: ServerEventPayloads['order:created']): OrderListItem {
  const customerName =
    'customerName' in payload && typeof payload.customerName === 'string'
      ? payload.customerName
      : '';
  return { ...payload, customerName };
}

/**
 * Gộp các trường của `Order` (payload `order:updated`, ack/response cập nhật trạng thái) vào bản
 * đang cache. Chỉ ghi đè trường của `Order`; trường riêng của bản cache (`customerName` của dòng
 * danh sách, `customer` của chi tiết) giữ nguyên, vì `Order` không có chúng. Dùng trên draft immer.
 */
export function mergeOrderFields<T extends Order>(target: T, order: Order): void {
  Object.assign(target, order);
}
