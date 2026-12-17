import type { Order, OrderListItem } from '@shoppulse/shared-types';

/**
 * Payload `order:created` → dòng của bảng Orders. Chỗ **duy nhất** tạo dòng từ sự kiện đơn mới.
 * Payload đã là `OrderListItem`, kèm tên khách (D-108): đơn mới chưa có trong cache nào nên client
 * không tự có tên. Sao chép để dòng trong cache không dùng chung object với action.
 */
export function orderRowFromCreated(payload: OrderListItem): OrderListItem {
  return { ...payload };
}

/**
 * Gộp các trường của `Order` (payload `order:updated`, ack/response cập nhật trạng thái) vào bản
 * đang cache. Chỉ ghi đè trường của `Order`; trường riêng của bản cache (`customerName` của dòng
 * danh sách, `customer` của chi tiết) giữ nguyên, vì `Order` không có chúng. Dùng trên draft immer.
 */
export function mergeOrderFields<T extends Order>(target: T, order: Order): void {
  Object.assign(target, order);
}
