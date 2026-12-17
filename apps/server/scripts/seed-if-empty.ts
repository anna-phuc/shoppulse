/**
 * Bước 2 của khởi động production (docker-entrypoint.sh, D-115): sau `prisma migrate deploy`,
 * seed dữ liệu demo nếu DB trống, rồi thoát. Được bundle thành `dist/seed-if-empty.js` (tsup).
 * Chạy được cả khi `NODE_ENV=production`: điều kiện "DB trống" là lớp bảo vệ, không xoá gì.
 */
import { databaseUrlSchema } from '../src/config/env.js';
import { serverRootFrom } from '../src/config/paths.js';
import { createPrismaClient } from '../src/db/client.js';
import { seedIfEmpty } from '../src/db/seed-if-empty.js';
import { DEFAULT_DATABASE_URL, resolveSqliteUrl } from '../src/db/sqlite-url.js';
import { consoleLogger } from '../src/lib/logger.js';
import { seed } from '../prisma/seed.js';

const url = databaseUrlSchema.parse(process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
const prisma = createPrismaClient(resolveSqliteUrl(url, serverRootFrom(import.meta.dirname)));
try {
  await seedIfEmpty(prisma, { seed, logger: consoleLogger });
} finally {
  await prisma.$disconnect();
}
