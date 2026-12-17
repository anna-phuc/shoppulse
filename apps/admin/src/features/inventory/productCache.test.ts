import { describe, expect, it } from 'vitest';

import {
  inventoryLow,
  makeProduct,
  orderWithItems,
  productCatalog,
  productUpdated,
} from './inventory.fixtures';
import { isLowStock, patchProducts } from './productCache';

const stockOf = (list: { id: string; stock: number }[], id: string) =>
  list.find((product) => product.id === id)?.stock;

describe('isLowStock', () => {
  it('dưới ngưỡng → sắp hết; bằng ngưỡng → không; ngưỡng 0 → không bao giờ', () => {
    expect(isLowStock({ stock: 9, lowStockThreshold: 10 })).toBe(true);
    expect(isLowStock({ stock: 10, lowStockThreshold: 10 })).toBe(false);
    expect(isLowStock({ stock: 0, lowStockThreshold: 0 })).toBe(false);
  });
});

describe('patchProducts', () => {
  it('order:created 2 dòng → trừ đúng qty ở 2 sản phẩm, sản phẩm khác giữ nguyên', () => {
    const list = productCatalog();
    const { next } = patchProducts(
      list,
      [
        orderWithItems([
          ['p_ao', 3],
          ['p_mu', 5],
        ]),
      ],
      {
        lowStock: false,
      },
    );
    expect(stockOf(next, 'p_ao')).toBe(27);
    expect(stockOf(next, 'p_mu')).toBe(75);
    expect(stockOf(next, 'p_low')).toBe(4);
    expect(list).toEqual(productCatalog());
  });

  it('trừ nhiều hơn tồn kho (trừ trùng) → kẹp ở 0, không âm', () => {
    const { next } = patchProducts(productCatalog(), [orderWithItems([['p_low', 7]])], {
      lowStock: false,
    });
    expect(stockOf(next, 'p_low')).toBe(0);
  });

  it('áp cả lô theo thứ tự: product:updated (nạp kho 200) rồi order:created trừ tiếp', () => {
    const restocked = makeProduct({ id: 'p_low', stock: 200, lowStockThreshold: 10 });
    const { next } = patchProducts(
      productCatalog(),
      [productUpdated(restocked), orderWithItems([['p_low', 2]])],
      { lowStock: false },
    );
    expect(stockOf(next, 'p_low')).toBe(198);
  });

  it('product:updated thay cả sản phẩm (stock và ngưỡng)', () => {
    const updated = makeProduct({
      id: 'p_ao',
      name: 'Áo thun cổ tròn',
      stock: 12,
      lowStockThreshold: 15,
    });
    const { next } = patchProducts(productCatalog(), [productUpdated(updated)], {
      lowStock: false,
    });
    expect(next.find((product) => product.id === 'p_ao')).toEqual(updated);
  });

  it('inventory:low ghi đè stock và ngưỡng bằng giá trị server', () => {
    const { next } = patchProducts(
      productCatalog(),
      [inventoryLow({ productId: 'p_ao', stock: 8, threshold: 10 })],
      { lowStock: false },
    );
    expect(next.find((product) => product.id === 'p_ao')).toMatchObject({
      stock: 8,
      lowStockThreshold: 10,
    });
  });

  it('không có gì đổi → trả chính danh sách cũ', () => {
    const list = productCatalog();
    const { next } = patchProducts(list, [orderWithItems([['p_khac', 1]])], { lowStock: false });
    expect(next).toBe(list);
  });

  describe('entry lowStock: báo khi tập sản phẩm sắp hết có thể đổi', () => {
    const lowList = () => productCatalog().filter(isLowStock);

    it('inventory:low của sản phẩm chưa có trong danh sách → có thể đổi', () => {
      const result = patchProducts(
        lowList(),
        [inventoryLow({ productId: 'p_ao', stock: 8, threshold: 10 })],
        { lowStock: true },
      );
      expect(result.lowStockMembershipMayChange).toBe(true);
    });

    it('product:updated làm sản phẩm trong danh sách hết "sắp hết", hoặc sản phẩm ngoài danh sách thành "sắp hết" → có thể đổi', () => {
      const restocked = makeProduct({ id: 'p_low', stock: 200, lowStockThreshold: 10 });
      expect(
        patchProducts(lowList(), [productUpdated(restocked)], { lowStock: true })
          .lowStockMembershipMayChange,
      ).toBe(true);
      const nowLow = makeProduct({ id: 'p_ao', stock: 30, lowStockThreshold: 50 });
      expect(
        patchProducts(lowList(), [productUpdated(nowLow)], { lowStock: true })
          .lowStockMembershipMayChange,
      ).toBe(true);
    });

    it('order:created chỉ trừ stock sản phẩm đã có (vẫn sắp hết), không báo đổi tập', () => {
      const result = patchProducts(
        lowList(),
        [
          orderWithItems([
            ['p_low', 1],
            ['p_ao', 1],
          ]),
        ],
        {
          lowStock: true,
        },
      );
      expect(stockOf(result.next, 'p_low')).toBe(3);
      expect(result.next.map((product) => product.id)).toEqual(['p_low']);
      expect(result.lowStockMembershipMayChange).toBe(false);
    });

    it('entry đầy đủ không bao giờ báo đổi tập', () => {
      const restocked = makeProduct({ id: 'p_low', stock: 200, lowStockThreshold: 10 });
      expect(
        patchProducts(productCatalog(), [productUpdated(restocked)], { lowStock: false })
          .lowStockMembershipMayChange,
      ).toBe(false);
    });
  });
});
