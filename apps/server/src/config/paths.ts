import path from 'node:path';

/**
 * Thư mục apps/server tính từ thư mục chứa entry đang chạy.
 * Entry luôn nằm ngay dưới apps/server: src/index.ts (tsx), dist/index.js (bản build),
 * prisma/seed.ts, scripts/db-reset.ts.
 */
export function serverRootFrom(entryDir: string): string {
  return path.resolve(entryDir, '..');
}
