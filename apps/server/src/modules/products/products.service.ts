import { productSchema, type Product, type ProductsResponse } from '@shoppulse/shared-types';

import type { PrismaClient } from '../../db/client.js';
import { HttpError } from '../../lib/errors.js';

type ProductRow = {
  id: string;
  name: string;
  sku: string;
  price: number;
  cost: number;
  stock: number;
  lowStockThreshold: number;
};

const productSelect = {
  id: true,
  name: true,
  sku: true,
  price: true,
  cost: true,
  stock: true,
  lowStockThreshold: true,
} as const;

function toProduct(row: ProductRow): Product {
  return productSchema.parse(row);
}

/** stock / ngưỡng; ngưỡng 0 nghĩa là không theo dõi → xếp cuối. */
function stockRatio(product: ProductRow): number {
  return product.lowStockThreshold === 0
    ? Number.POSITIVE_INFINITY
    : product.stock / product.lowStockThreshold;
}

export function createProductsService({ prisma }: { prisma: PrismaClient }) {
  return {
    /** Sắp theo tỉ lệ stock/ngưỡng tăng dần (sắp hết nhất lên đầu), cùng tỉ lệ thì theo SKU. */
    async list({ lowStock }: { lowStock?: boolean | undefined }): Promise<ProductsResponse> {
      const rows = await prisma.product.findMany({
        where: lowStock ? { stock: { lt: prisma.product.fields.lowStockThreshold } } : {},
        select: productSelect,
      });
      const sorted = rows.toSorted(
        (a, b) => stockRatio(a) - stockRatio(b) || a.sku.localeCompare(b.sku),
      );
      return { items: sorted.map(toProduct) };
    },

    /**
     * Nạp lại kho lên `toStock` nếu đang thấp hơn (burst của simulator, T06). Một lệnh update có
     * điều kiện nên không ghi đè khi kho đã đủ. Trả `true` nếu đã nạp.
     */
    async restock(id: string, toStock: number): Promise<boolean> {
      const { count } = await prisma.product.updateMany({
        where: { id, stock: { lt: toStock } },
        data: { stock: toStock },
      });
      return count === 1;
    },

    /** Chỉ sửa ngưỡng tồn kho (body đã qua updateProductSchema). */
    async updateThreshold(id: string, lowStockThreshold: number): Promise<Product> {
      const { count } = await prisma.product.updateMany({
        where: { id },
        data: { lowStockThreshold },
      });
      if (count === 0) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy sản phẩm');
      const row = await prisma.product.findUniqueOrThrow({ where: { id }, select: productSelect });
      return toProduct(row);
    },
  };
}

export type ProductsService = ReturnType<typeof createProductsService>;
