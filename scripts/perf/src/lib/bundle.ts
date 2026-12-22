/**
 * First-load JS theo route từ `.next/diagnostics/route-bundle-stats.json` của `next build` (Next 16,
 * Turbopack). File này không có trong docs của Next 16.5.1 (D-055, D-124): nếu bản sau đổi tên, script
 * báo lỗi rõ và gợi ý `next analyze export`.
 */

export type RouteBundleStat = {
  route: string;
  firstLoadUncompressedJsBytes: number;
  firstLoadChunkPaths: string[];
};

export type ChunkSize = { raw: number; gzip: number; brotli: number };

export type RouteSize = {
  route: string;
  chunks: number;
  raw: number;
  gzip: number;
  brotli: number;
  /** Phần chỉ route này (và route khác không dùng chung với mọi route) mới tải, thô. */
  ownRaw: number;
};

export type BundleReport = {
  app: string;
  routes: RouteSize[];
  shared: { chunks: number; raw: number; gzip: number; brotli: number };
};

export function parseRouteBundleStats(input: unknown): RouteBundleStat[] {
  if (!Array.isArray(input)) throw new Error('route-bundle-stats.json: không phải mảng');
  return input.map((item: unknown, index) => {
    if (typeof item !== 'object' || item === null) {
      throw new Error(`route-bundle-stats.json[${String(index)}]: không phải object`);
    }
    const record = item as Record<string, unknown>;
    const { route, firstLoadUncompressedJsBytes, firstLoadChunkPaths } = record;
    if (
      typeof route !== 'string' ||
      typeof firstLoadUncompressedJsBytes !== 'number' ||
      !Array.isArray(firstLoadChunkPaths) ||
      !firstLoadChunkPaths.every((p): p is string => typeof p === 'string')
    ) {
      throw new Error(`route-bundle-stats.json[${String(index)}]: thiếu route/kích thước/chunk`);
    }
    return { route, firstLoadUncompressedJsBytes, firstLoadChunkPaths };
  });
}

/** Cộng kích thước chunk theo route; chunk có ở **mọi** route là phần chung. */
export function buildBundleReport(
  app: string,
  stats: readonly RouteBundleStat[],
  sizeOf: (chunkPath: string) => ChunkSize,
): BundleReport {
  const sets = stats.map((s) => new Set(s.firstLoadChunkPaths));
  const first = sets[0];
  const sharedPaths = first ? [...first].filter((p) => sets.every((set) => set.has(p))) : [];
  const sharedSet = new Set(sharedPaths);
  const sum = (paths: Iterable<string>) => {
    const total = { raw: 0, gzip: 0, brotli: 0 };
    for (const p of paths) {
      const size = sizeOf(p);
      total.raw += size.raw;
      total.gzip += size.gzip;
      total.brotli += size.brotli;
    }
    return total;
  };
  const routes = stats
    .map((s) => {
      const total = sum(s.firstLoadChunkPaths);
      const own = sum(s.firstLoadChunkPaths.filter((p) => !sharedSet.has(p)));
      return { route: s.route, chunks: s.firstLoadChunkPaths.length, ...total, ownRaw: own.raw };
    })
    .sort((a, b) => a.route.localeCompare(b.route));
  return { app, routes, shared: { chunks: sharedPaths.length, ...sum(sharedPaths) } };
}

export type RawMismatch = { route: string; ours: number; next: number };

/**
 * Đối chiếu tổng thô tự cộng với `firstLoadUncompressedJsBytes` Next ghi cho từng route. Lệch nghĩa là
 * đọc sai danh sách chunk (hoặc Next đổi cách tính): số gzip/brotli suy từ đó cũng sai.
 */
export function crossCheckRaw(
  stats: readonly RouteBundleStat[],
  report: BundleReport,
): RawMismatch[] {
  const ours = new Map(report.routes.map((r) => [r.route, r.raw]));
  return stats.flatMap((s) => {
    const raw = ours.get(s.route);
    return raw === s.firstLoadUncompressedJsBytes
      ? []
      : [{ route: s.route, ours: raw ?? 0, next: s.firstLoadUncompressedJsBytes }];
  });
}

export type RouteDelta = {
  app: string;
  route: string;
  rawBefore: number | null;
  rawAfter: number | null;
  gzipBefore: number | null;
  gzipAfter: number | null;
};

/** Chênh lệch theo route giữa hai báo cáo (trước/sau một tối ưu). Route chỉ có ở một bên → `null`. */
export function compareReports(
  before: readonly BundleReport[],
  after: readonly BundleReport[],
): RouteDelta[] {
  const key = (app: string, route: string) => `${app} ${route}`;
  const index = (reports: readonly BundleReport[]) =>
    new Map(reports.flatMap((r) => r.routes.map((route) => [key(r.app, route.route), route])));
  const b = index(before);
  const a = index(after);
  const keys = [...new Set([...b.keys(), ...a.keys()])].sort();
  return keys.map((k) => {
    const [app = '', route = ''] = k.split(' ');
    const rb = b.get(k);
    const ra = a.get(k);
    return {
      app,
      route,
      rawBefore: rb?.raw ?? null,
      rawAfter: ra?.raw ?? null,
      gzipBefore: rb?.gzip ?? null,
      gzipAfter: ra?.gzip ?? null,
    };
  });
}

export const kb = (bytes: number) => (bytes / 1024).toFixed(1).replace('.', ',');

/** Chênh lệch có dấu, KB: `+1,2` / `−3,4` (U+2212) / `0,0`. */
export function signedKb(before: number | null, after: number | null): string {
  if (before === null || after === null) return '–';
  const delta = after - before;
  if (delta === 0) return '0,0';
  return `${delta > 0 ? '+' : '−'}${kb(Math.abs(delta))}`;
}
