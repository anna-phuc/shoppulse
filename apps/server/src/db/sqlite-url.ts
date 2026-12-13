import path from 'node:path';

export const DEFAULT_DATABASE_URL = 'file:./dev.db';

/**
 * Đổi `file:<đường dẫn tương đối>` thành `file:<đường dẫn tuyệt đối>` tính từ `baseDir`.
 * CLI Prisma và adapter better-sqlite3 hiểu đường dẫn tương đối theo thư mục khác nhau,
 * nên mọi nơi đều resolve theo thư mục apps/server để trỏ về cùng một file.
 */
export function resolveSqliteUrl(url: string, baseDir: string): string {
  if (!url.startsWith('file:')) {
    throw new Error('DATABASE_URL phải có dạng file:<đường dẫn> (SQLite)');
  }
  const filePath = url.slice('file:'.length);
  if (filePath === '') {
    throw new Error('DATABASE_URL thiếu đường dẫn file sau "file:"');
  }
  if (filePath === ':memory:') {
    return url;
  }
  return `file:${path.resolve(baseDir, filePath)}`;
}

/** Bỏ tiền tố `file:` để lấy đường dẫn file. */
export function sqliteFilePath(url: string): string {
  return url.startsWith('file:') ? url.slice('file:'.length) : url;
}
