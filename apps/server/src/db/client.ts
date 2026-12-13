import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';

import { Prisma, PrismaClient } from '../../generated/prisma/client.js';

export { Prisma, PrismaClient };

/** Client dùng được cả ngoài lẫn trong `$transaction` (repo nhận tham số này). */
export type DbClient = PrismaClient | Prisma.TransactionClient;

/** `databaseUrl` nên là đường dẫn tuyệt đối (xem resolveSqliteUrl). */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: databaseUrl }) });
}

/** Lỗi vi phạm ràng buộc unique của Prisma (P2002). */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
