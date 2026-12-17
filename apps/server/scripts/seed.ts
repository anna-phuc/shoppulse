/**
 * `pnpm db:seed`: xoá dữ liệu trong các bảng rồi seed lại (T03).
 * Tách khỏi `prisma/seed.ts` (D-115): module seed chỉ export, nên bundle production dùng `seed()` mà
 * không kéo theo lệnh xoá này. Từ chối chạy khi `NODE_ENV=production`; production dùng
 * `seed-if-empty` (chỉ seed khi DB trống).
 */
import { databaseUrlSchema } from '../src/config/env.js';
import { serverRootFrom } from '../src/config/paths.js';
import { createPrismaClient } from '../src/db/client.js';
import { DEFAULT_DATABASE_URL, resolveSqliteUrl } from '../src/db/sqlite-url.js';
import { seed } from '../prisma/seed.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('Không chạy seed khi NODE_ENV=production (seed xoá dữ liệu hiện có).');
}
const url = databaseUrlSchema.parse(process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
const prisma = createPrismaClient(resolveSqliteUrl(url, serverRootFrom(import.meta.dirname)));
const started = performance.now();
try {
  const summary = await seed(prisma);
  const ms = Math.round(performance.now() - started);
  console.log(`Seed xong trong ${ms}ms:`, summary);
} finally {
  await prisma.$disconnect();
}
