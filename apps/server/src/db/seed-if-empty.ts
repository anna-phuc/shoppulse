import type { Logger } from '../lib/logger.js';
import type { PrismaClient } from './client.js';

export type SeedIfEmptyResult = 'seeded' | 'skipped';

export type SeedIfEmptyDeps = {
  /** Hàm seed đầy đủ (`seed` của prisma/seed.ts); chỉ được gọi khi DB trống. */
  seed: (prisma: PrismaClient) => Promise<unknown>;
  logger: Pick<Logger, 'info'>;
};

/**
 * Khởi động production (D-115): seed dữ liệu demo **chỉ khi DB chưa có dữ liệu nào**.
 * Xét cả 4 bảng gốc (user, customer, product, order): còn bất kỳ bản ghi nào thì bỏ qua, vì seed
 * xoá sạch các bảng trước khi tạo (mất refresh token → mọi người bị đăng xuất). `seed()` chạy trong
 * một transaction nên không có trạng thái nửa chừng để phải xử lý.
 */
export async function seedIfEmpty(
  prisma: PrismaClient,
  { seed, logger }: SeedIfEmptyDeps,
): Promise<SeedIfEmptyResult> {
  const [users, customers, products, orders] = await Promise.all([
    prisma.user.count(),
    prisma.customer.count(),
    prisma.product.count(),
    prisma.order.count(),
  ]);
  if (users + customers + products + orders > 0) {
    logger.info(
      `seed-if-empty: skipped (DB đã có dữ liệu: ${users} user, ${customers} khách, ${products} sản phẩm, ${orders} đơn)`,
    );
    return 'skipped';
  }
  await seed(prisma);
  logger.info('seed-if-empty: seeded (DB trống, đã tạo dữ liệu demo)');
  return 'seeded';
}
