/**
 * Bước 1 của `pnpm db:reset`: xoá file SQLite (sau đó script npm chạy migrate deploy + seed).
 * Không dùng `prisma migrate reset` (D-019): Prisma chặn AI agent chạy lệnh này,
 * và script riêng cho phép kiểm tra chặt file nào được xoá.
 */
import { serverRootFrom } from '../src/config/paths.js';
import { DEFAULT_DATABASE_URL } from '../src/db/sqlite-url.js';
import { ResetRefusedError, deleteSqliteFiles, resolveResetTarget } from '../src/db/reset-guard.js';

try {
  const target = resolveResetTarget({
    databaseUrl: process.env.DATABASE_URL?.trim() || DEFAULT_DATABASE_URL,
    nodeEnv: process.env.NODE_ENV,
    serverRoot: serverRootFrom(import.meta.dirname),
  });
  console.log(`db:reset sẽ xoá: ${target}`);
  const deleted = deleteSqliteFiles(target);
  console.log(
    deleted.length > 0 ? `Đã xoá ${deleted.length} file.` : 'Chưa có DB, bỏ qua bước xoá.',
  );
} catch (error) {
  if (error instanceof ResetRefusedError) {
    console.error(`db:reset dừng: ${error.message}`);
    process.exit(1);
  }
  throw error;
}
