/**
 * First-load JS theo route của Admin và Customer (T21, D-124), từ bản build hiện có trong `.next`
 * (`route-bundle-stats.json` của Next 16). Thô, gzip (mức 9) và brotli tính từng chunk bằng `node:zlib`.
 *
 * Build trước bằng `pnpm -F @shoppulse/perf build:deploy` (bản giống deploy: Admin có demo tools). Xem module
 * nào nằm ở đâu: `pnpm -F @shoppulse/admin exec next analyze` (Turbopack, có sẵn trong Next 16).
 *
 *   node src/bundle-report.ts [--compare results/<file>-bundle.json] [--root <checkout khác>]
 *
 * `--root`: đọc `.next` của một checkout khác (ví dụ worktree của `main` đã build cùng env), để có file
 * `.json` của `main` mà `--compare`. Gzip/brotli là ước lượng tự nén từng chunk, không phải số server gửi.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { brotliCompressSync, gzipSync } from 'node:zlib';

import {
  buildBundleReport,
  compareReports,
  crossCheckRaw,
  kb,
  parseRouteBundleStats,
  signedKb,
  type BundleReport,
  type ChunkSize,
  type RawMismatch,
} from './lib/bundle.ts';
import { REPO_ROOT, RESULTS_DIR } from './lib/env.ts';
import {
  appVersions,
  collectWarnings,
  formatVersions,
  gitState,
  readBuildMarker,
} from './lib/machine.ts';
import { warningsSection } from './lib/warnings.ts';
import { table } from './lib/markdown.ts';

const { values } = parseArgs({
  options: { compare: { type: 'string' }, root: { type: 'string' } },
});
const root = path.resolve(values.root ?? REPO_ROOT);
const external = root !== path.resolve(REPO_ROOT);
const mismatches: Array<RawMismatch & { app: string }> = [];

function reportFor(app: 'admin' | 'customer'): BundleReport {
  const appDir = path.join(root, 'apps', app);
  const statsFile = path.join(appDir, '.next/diagnostics/route-bundle-stats.json');
  if (!existsSync(statsFile)) {
    throw new Error(
      `Không có ${statsFile}. Chạy pnpm -F @shoppulse/perf build:deploy trước. Nếu bản Next mới đổi tên file này, dùng "next analyze --output" rồi "next analyze export".`,
    );
  }
  const stats = parseRouteBundleStats(JSON.parse(readFileSync(statsFile, 'utf8')));
  const cache = new Map<string, ChunkSize>();
  const report = buildBundleReport(app, stats, (chunkPath) => {
    let size = cache.get(chunkPath);
    if (!size) {
      const buf = readFileSync(path.join(appDir, chunkPath));
      size = {
        raw: buf.length,
        gzip: gzipSync(buf, { level: 9 }).length,
        brotli: brotliCompressSync(buf).length,
      };
      cache.set(chunkPath, size);
    }
    return size;
  });
  mismatches.push(...crossCheckRaw(stats, report).map((m) => ({ app, ...m })));
  return report;
}

const reports = [reportFor('admin'), reportFor('customer')];
// Checkout khác: không có marker của @shoppulse/perf; ghi HEAD của chính checkout đó.
const marker = external ? null : readBuildMarker();
const git = external ? gitState(root) : gitState();
const warnings = external ? [] : collectWarnings('deploy');
const stamp = new Date().toISOString().replaceAll(':', '-');

const sections = reports.map(
  (report) => `### ${report.app === 'admin' ? 'Admin' : 'Customer'}

${table(
  [
    'Route',
    'Chunk',
    'Thô (KB)',
    'Gzip (KB, ước lượng mức 9)',
    'Brotli (KB, ước lượng mức 11)',
    'Riêng route, thô (KB)',
  ],
  report.routes.map((r) => [
    r.route,
    String(r.chunks),
    kb(r.raw),
    kb(r.gzip),
    kb(r.brotli),
    kb(r.ownRaw),
  ]),
)}

Dùng chung cho mọi route: ${String(report.shared.chunks)} chunk, ${kb(report.shared.raw)} KB thô / ${kb(report.shared.gzip)} KB gzip / ${kb(report.shared.brotli)} KB brotli.`,
);

let compareSection = '';
if (values.compare) {
  const before = (JSON.parse(readFileSync(values.compare, 'utf8')) as { reports: BundleReport[] })
    .reports;
  const deltas = compareReports(before, reports);
  compareSection = `\n## So với ${path.basename(values.compare)}\n\n${table(
    [
      'App',
      'Route',
      'Thô trước',
      'Thô sau',
      'Δ thô',
      'Gzip trước (ước lượng)',
      'Gzip sau (ước lượng)',
      'Δ gzip',
    ],
    deltas.map((d) => [
      d.app,
      d.route,
      d.rawBefore === null ? '–' : kb(d.rawBefore),
      d.rawAfter === null ? '–' : kb(d.rawAfter),
      signedKb(d.rawBefore, d.rawAfter),
      d.gzipBefore === null ? '–' : kb(d.gzipBefore),
      d.gzipAfter === null ? '–' : kb(d.gzipAfter),
      signedKb(d.gzipBefore, d.gzipAfter),
    ]),
  )}\n`;
}

const sourceNote = external ? ` của checkout ${root}` : '';
const crossCheckLine =
  mismatches.length === 0
    ? 'khớp từng byte ở mọi route.'
    : `⚠ LỆCH ở ${String(mismatches.length)} route: ${mismatches
        .map((m) => `${m.app} ${m.route} tự cộng ${String(m.ours)} B, Next ${String(m.next)} B`)
        .join('; ')}.`;

const md = `# Bundle ${stamp}

${warningsSection(warnings)}

- Nguồn: \`.next/diagnostics/route-bundle-stats.json\` (Next 16, Turbopack)${sourceNote}. "First load" = mọi chunk JS route cần lúc tải đầu. Next ≤ 15 in cột này đã nén gzip; ở đây ghi thô (byte trên đĩa) và hai số **ước lượng**: gzip mức 9 và brotli mức 11 tự nén từng chunk bằng \`node:zlib\`, không phải số server gửi (server nén cả gói theo mức của nó).
- Đối chiếu thô với \`firstLoadUncompressedJsBytes\` của Next: ${crossCheckLine}
- Admin: ${formatVersions(appVersions('admin', root))}; Customer: ${formatVersions(appVersions('customer', root))}
- Build: ${external ? 'build ngoài @shoppulse/perf (cùng env với build:deploy)' : marker ? `${marker.profile ? 'CÓ --profile (không phải bản deploy)' : 'giống deploy'}, demo tools, ${marker.builtAt}, git ${marker.gitHead}${marker.gitDirty ? ' (dirty)' : ''}` : 'không rõ (không phải build của @shoppulse/perf)'}; git ${external ? 'của checkout' : 'lúc đo'} ${git.head}${git.dirty ? ' (dirty)' : ''}

${sections.join('\n\n')}
${compareSection}`;

mkdirSync(RESULTS_DIR, { recursive: true });
const base = path.join(RESULTS_DIR, `${stamp}-bundle`);
writeFileSync(
  `${base}.json`,
  `${JSON.stringify({ root, marker, git, warnings, mismatches, reports }, null, 2)}\n`,
);
writeFileSync(`${base}.md`, md);
console.log(md);
console.log(`[perf] Kết quả: ${base}.md và .json (dùng .json cho --compare lần sau)`);
