import type { Product, SyncedEvent } from '@shoppulse/shared-types';
import { createNextState } from '@reduxjs/toolkit';

/**
 * "Sắp hết": tồn kho dưới ngưỡng. Cùng điều kiện với `GET /products?lowStock=true` của server, nên
 * ngưỡng 0 (không theo dõi) không bao giờ sắp hết.
 */
export function isLowStock(product: Pick<Product, 'stock' | 'lowStockThreshold'>): boolean {
  return product.stock < product.lowStockThreshold;
}

/** Sự kiện làm đổi dữ liệu sản phẩm trong cache. */
export function isProductEvent(item: SyncedEvent): boolean {
  return (
    item.event === 'order:created' ||
    item.event === 'product:updated' ||
    item.event === 'inventory:low'
  );
}

export type ProductsPatch = {
  /** Chính `list` nếu không có gì đổi. */
  next: Product[];
  /**
   * Chỉ với entry `lowStock`: danh sách sản phẩm sắp hết có thể đã thêm/bớt phần tử. Entry này
   * không tự chèn/bỏ dòng (thứ tự là của server), mà để caller invalidate tag `LOW_STOCK`.
   */
  lowStockMembershipMayChange: boolean;
};

/**
 * Áp một lô sự kiện lên danh sách sản phẩm của một entry `getProducts`, theo đúng thứ tự trong lô
 * (thứ tự seq của server):
 * - `order:created`: trừ `qty` của từng dòng hàng vào sản phẩm có trong danh sách. Kẹp ở 0 để một
 *   lần trừ trùng (REST và lô sự kiện chen nhau, D-056) không làm tồn kho âm.
 * - `product:updated`: thay cả sản phẩm bằng payload (giá trị tuyệt đối, D-040).
 * - `inventory:low`: ghi đè `stock` và ngưỡng bằng giá trị server vừa tính, tự sửa lệch nếu có.
 */
export function patchProducts(
  list: Product[],
  events: readonly SyncedEvent[],
  { lowStock }: { lowStock: boolean },
): ProductsPatch {
  let lowStockMembershipMayChange = false;
  const next = createNextState(list, (draft) => {
    for (const item of events) {
      if (item.event === 'order:created') {
        for (const line of item.envelope.payload.items) {
          const product = draft.find((candidate) => candidate.id === line.productId);
          if (product) product.stock = Math.max(0, product.stock - line.qty);
        }
      } else if (item.event === 'product:updated') {
        const payload = item.envelope.payload;
        const index = draft.findIndex((candidate) => candidate.id === payload.id);
        if (index >= 0) {
          if (lowStock && !isLowStock(payload)) lowStockMembershipMayChange = true;
          draft[index] = payload;
        } else if (lowStock && isLowStock(payload)) {
          lowStockMembershipMayChange = true;
        }
      } else if (item.event === 'inventory:low') {
        const { productId, stock, threshold } = item.envelope.payload;
        const product = draft.find((candidate) => candidate.id === productId);
        if (product) {
          product.stock = stock;
          product.lowStockThreshold = threshold;
        } else if (lowStock) {
          lowStockMembershipMayChange = true;
        }
      }
    }
  });
  return { next, lowStockMembershipMayChange };
}
