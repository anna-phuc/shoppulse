import { ROOMS, productSchema, type Product, type ProductsResponse } from '@shoppulse/shared-types';

import type { PrismaClient } from '../../db/client.js';
import { HttpError } from '../../lib/errors.js';
import type { Publisher } from '../../realtime/publisher.js';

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

export function createProductsService({
  prisma,
  publisher,
}: {
  prisma: PrismaClient;
  publisher: Publisher;
}) {
  /**
   * Đọc lại sau khi ghi rồi phát `product:updated` tới admins (lưu event log): T14 trừ kho theo
   * `order:created`, nên mọi thay đổi kho/ngưỡng ngoài luồng đặt đơn phải được báo riêng (D-040).
   */
  async function publishUpdated(id: string): Promise<Product> {
    const product = toProduct(
      await prisma.product.findUniqueOrThrow({ where: { id }, select: productSelect }),
    );
    publisher.publish('product:updated', [ROOMS.admins], product);
    return product;
  }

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
     * điều kiện nên không ghi đè khi kho đã đủ. Trả `true` nếu đã nạp (và đã phát `product:updated`).
     */
    async restock(id: string, toStock: number): Promise<boolean> {
      const { count } = await prisma.product.updateMany({
        where: { id, stock: { lt: toStock } },
        data: { stock: toStock },
      });
      if (count !== 1) return false;
      await publishUpdated(id);
      return true;
    },

    /** Chỉ sửa ngưỡng tồn kho (body đã qua updateProductSchema). */
    async updateThreshold(id: string, lowStockThreshold: number): Promise<Product> {
      const { count } = await prisma.product.updateMany({
        where: { id },
        data: { lowStockThreshold },
      });
      if (count === 0) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy sản phẩm');
      return publishUpdated(id);
    },
  };
}

export type ProductsService = ReturnType<typeof createProductsService>;
