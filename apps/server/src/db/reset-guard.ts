import { existsSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';

/** db:reset bị từ chối; thông báo nói rõ lý do và cách sửa. */
export class ResetRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResetRefusedError';
  }
}

export type ResetTargetInput = {
  databaseUrl: string;
  nodeEnv: string | undefined;
  /** Thư mục apps/server: đường dẫn tương đối tính từ đây. */
  serverRoot: string;
  /** Chỉ được xoá file nằm trong các thư mục này (mặc định: apps/server). */
  allowedRoots?: readonly string[];
};

/** realpath của thư mục gần nhất đã tồn tại, rồi nối phần còn lại (chặn symlink trỏ ra ngoài). */
function realpathLoose(target: string): string {
  let existing = target;
  const rest: string[] = [];
  while (!existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  return path.join(realpathSync(existing), ...rest);
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Kiểm tra trước khi xoá DB và trả đường dẫn tuyệt đối của file sẽ xoá.
 * Chỉ cho phép khi: NODE_ENV khác production, URL dạng `file:`, đuôi `.db`,
 * và file (sau khi resolve symlink) nằm trong thư mục cho phép.
 */
export function resolveResetTarget({
  databaseUrl,
  nodeEnv,
  serverRoot,
  allowedRoots = [serverRoot],
}: ResetTargetInput): string {
  if (nodeEnv === 'production') {
    throw new ResetRefusedError('Từ chối db:reset khi NODE_ENV=production.');
  }
  if (!databaseUrl.startsWith('file:')) {
    throw new ResetRefusedError(
      `DATABASE_URL phải có dạng file:<đường dẫn>.db, nhận được "${databaseUrl}".`,
    );
  }
  const filePath = databaseUrl.slice('file:'.length);
  if (filePath === '' || filePath === ':memory:') {
    throw new ResetRefusedError('DATABASE_URL phải trỏ tới một file .db cụ thể.');
  }
  const absolute = path.resolve(serverRoot, filePath);
  if (path.extname(absolute) !== '.db') {
    throw new ResetRefusedError(`Chỉ xoá file đuôi .db, nhận được "${absolute}".`);
  }

  const real = realpathLoose(absolute);
  const roots = allowedRoots.map(realpathLoose);
  if (!roots.some((root) => isInside(root, real))) {
    throw new ResetRefusedError(
      `File "${real}" nằm ngoài thư mục được phép (${roots.join(', ')}).`,
    );
  }
  return real;
}

/** Xoá file DB cùng các file phụ của SQLite. Trả danh sách file đã xoá. */
export function deleteSqliteFiles(dbPath: string): string[] {
  const deleted: string[] = [];
  for (const file of [dbPath, `${dbPath}-journal`, `${dbPath}-wal`, `${dbPath}-shm`]) {
    if (existsSync(file)) {
      rmSync(file);
      deleted.push(file);
    }
  }
  return deleted;
}
