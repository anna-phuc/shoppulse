/**
 * Lighthouse mobile cho 4 trang (T21, D-124): Admin `/admin/login`, Admin `/admin` (đã đăng nhập),
 * Customer `/orders`, Customer `/orders/[id]`. Chỉ chạy local (không CI).
 *
 * Cần bản giống deploy: `pnpm -F @shoppulse/perf build:deploy` (không `--profile`). Script tự dựng môi
 * trường 4400/3400/3401 (simulator `paused`, trang không đổi trong lúc đo).
 *
 * - Chromium của Playwright mở bằng `launchPersistentContext` có `--remote-debugging-port`: tab mà
 *   Lighthouse mở qua CDP nằm trong context mặc định, tức chính profile này, nên có cookie đăng nhập.
 *   (Context tạo bằng `browser.newContext()` là context riêng, tab Lighthouse sẽ không có cookie.)
 * - Đo trang đăng nhập Admin trước khi đăng nhập. Sau đó đăng nhập Admin và Customer bằng UI (hai cookie
 *   khác tên, D-049), rồi **đóng mọi tab app**: tab còn mở giữ access token và có thể refresh bằng cookie
 *   cũ sau khi tab Lighthouse đã xoay vòng cookie → server coi là dùng lại token, thu hồi cả family.
 * - Lighthouse 13 mặc định chỉ xoá `file_systems, shader_cache, service_workers, cache_storage` trước mỗi
 *   lượt (không xoá cookie, không xoá localStorage), nên giữ được phiên mà vẫn đo lần tải lạnh.
 * - Mỗi trang `--runs` lượt (mặc định 5), tuần tự. Lượt kết thúc ở trang đăng nhập (mất phiên) bị loại.
 *
 *   node src/lighthouse.ts [--runs 5]
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { chromium, type BrowserContext } from '@playwright/test';
import lighthouse from 'lighthouse';

import { parseLighthouseArgs } from './lib/args.ts';
import {
  ADMIN_URL,
  CUSTOMER_URL,
  PERF_PORTS,
  PERF_ROOT,
  RESULTS_DIR,
  startPerfEnv,
} from './lib/env.ts';
import { summarizePage, type LhrLike, CATEGORIES } from './lib/lighthouseSummary.ts';
import {
  appVersions,
  collectWarnings,
  formatVersions,
  gitState,
  machineInfo,
  readBuildMarker,
} from './lib/machine.ts';
import { table } from './lib/markdown.ts';
import { warningsSection } from './lib/warnings.ts';
import { formatDescribed, formatNumber } from './lib/stats.ts';

const { runs } = parseLighthouseArgs(process.argv.slice(2));
const CDP_PORT = 9334;
const PROFILE_DIR = path.join(PERF_ROOT, '.profile/lighthouse');

const marker = readBuildMarker();
// In ngay lúc bắt đầu (còn kịp Ctrl+C), kiểm lại lúc kết thúc (cắm/rút sạc giữa chừng).
const startWarnings = collectWarnings('deploy');

type PageSpec = { name: string; url: string; expectedPath: string };

async function closeAppTabs(context: BrowserContext): Promise<void> {
  const pages = context.pages();
  for (const page of pages.slice(1)) await page.close();
  await pages[0]?.goto('about:blank');
}

const stamp = new Date().toISOString().replaceAll(':', '-');
const outDir = path.join(RESULTS_DIR, `${stamp}-lighthouse`);
mkdirSync(outDir, { recursive: true });
rmSync(PROFILE_DIR, { recursive: true, force: true });

const env = await startPerfEnv(['admin', 'customer']);
const context = await chromium.launchPersistentContext(PROFILE_DIR, {
  channel: 'chromium',
  headless: true,
  args: [`--remote-debugging-port=${String(CDP_PORT)}`],
  locale: 'vi-VN',
  timezoneId: 'Asia/Ho_Chi_Minh',
});
let chromiumVersion: string | undefined;
let lighthouseVersion = 'unknown';
const results: Array<{ spec: PageSpec; lhrs: LhrLike[] }> = [];

async function measure(spec: PageSpec): Promise<void> {
  const lhrs: LhrLike[] = [];
  for (let i = 0; i < runs; i++) {
    console.log(`[perf] Lighthouse ${spec.name} ${String(i + 1)}/${String(runs)}`);
    const result = await lighthouse(spec.url, {
      port: CDP_PORT,
      logLevel: 'error',
      output: 'html',
      onlyCategories: [...CATEGORIES],
    });
    if (!result) throw new Error('Lighthouse không trả kết quả');
    lighthouseVersion = result.lhr.lighthouseVersion;
    const file = path.join(outDir, `${spec.name}-${String(i + 1)}`);
    writeFileSync(`${file}.json`, JSON.stringify(result.lhr));
    if (typeof result.report === 'string') writeFileSync(`${file}.html`, result.report);
    lhrs.push(result.lhr);
    await closeAppTabs(context);
  }
  results.push({ spec, lhrs });
}

try {
  const page = context.pages()[0] ?? (await context.newPage());
  // User agent của Chromium chỉ còn số phiên bản chính (UA reduction); bản đầy đủ lấy qua CDP.
  const cdp = await context.newCDPSession(page);
  chromiumVersion = (await cdp.send('Browser.getVersion')).product;
  await cdp.detach();

  // 1. Trang đăng nhập Admin, khi profile chưa có phiên nào.
  await page.goto('about:blank');
  await measure({
    name: 'admin-login',
    url: `${ADMIN_URL}/admin/login`,
    expectedPath: '/admin/login',
  });

  // 2. Đăng nhập Admin và Customer bằng UI, lấy id một đơn của khách demo.
  await page.goto(`${ADMIN_URL}/admin/login?next=%2Fadmin`);
  await page.getByRole('button', { name: 'Dùng tài khoản demo' }).click();
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/admin');
  await page.getByText('Live', { exact: true }).waitFor();

  await page.goto(`${CUSTOMER_URL}/login?next=%2Forders`);
  await page.getByRole('button', { name: 'Dùng tài khoản demo' }).click();
  await page.waitForURL((url) => url.pathname === '/orders');
  const href = await page.locator('a[href^="/orders/"]').first().getAttribute('href');
  if (!href) throw new Error('Không tìm thấy đơn nào của khách demo');
  await closeAppTabs(context);

  // 3. Các trang cần đăng nhập, tuần tự.
  await measure({ name: 'admin-overview', url: `${ADMIN_URL}/admin`, expectedPath: '/admin' });
  await measure({
    name: 'customer-orders',
    url: `${CUSTOMER_URL}/orders`,
    expectedPath: '/orders',
  });
  await measure({
    name: 'customer-order-detail',
    url: `${CUSTOMER_URL}${href}`,
    expectedPath: href,
  });
} finally {
  await context.close();
  await env.stop();
  rmSync(PROFILE_DIR, { recursive: true, force: true });
}

const machine = machineInfo();
const git = gitState();
const warnings = [...new Set([...startWarnings, ...collectWarnings('deploy')])];
const rows: string[][] = [];
const problems: string[] = [];
for (const { spec, lhrs } of results) {
  const summary = summarizePage(lhrs, spec.expectedPath);
  problems.push(...summary.invalid.map((reason) => `${spec.name}: ${reason}`));
  if (!summary.median || !summary.ranges) {
    rows.push([spec.name, '0', '–', '–', '–', '–', '–', '–', '–', '–', '–', '–', '–']);
    continue;
  }
  const { scores, metrics } = summary.median;
  rows.push([
    spec.name,
    String(summary.valid),
    String(scores.performance),
    formatDescribed(summary.ranges.performance),
    String(scores.accessibility),
    formatDescribed(summary.ranges.accessibility),
    String(scores['best-practices']),
    formatDescribed(summary.ranges['best-practices']),
    `${formatNumber(metrics.fcp / 1000, 2)} s`,
    `${formatNumber(metrics.lcp / 1000, 2)} s`,
    `${formatNumber(metrics.tbt)} ms`,
    formatNumber(metrics.cls, 3),
    summary.benchmarkIndex ? formatDescribed(summary.benchmarkIndex) : 'không ghi',
  ]);
}

const md = `# Lighthouse ${stamp}

${warningsSection(warnings)}

## Điều kiện

- Máy: ${machine.model ?? ''} ${machine.cpu}, ${String(machine.cores)} nhân, ${String(machine.memoryGb)} GB, ${machine.os}; nguồn: ${machine.power ?? 'không rõ'}; Low Power Mode: ${String(machine.lowPowerMode)}
- Node ${machine.node}, Lighthouse ${lighthouseVersion}, Chromium ${chromiumVersion ?? 'không rõ'} (headless)
- Admin: ${formatVersions(appVersions('admin'))}; Customer: ${formatVersions(appVersions('customer'))}
- Mobile mặc định của Lighthouse (emulation Moto G Power, throttling simulate); categories: Performance, Accessibility, Best Practices
- Build: ${marker ? `${marker.profile ? 'CÓ --profile (không nên dùng cho Lighthouse)' : 'giống deploy'}, demo tools, ${marker.builtAt}, git ${marker.gitHead}${marker.gitDirty ? ' (dirty)' : ''}` : 'không rõ'}; git lúc đo ${git.head}${git.dirty ? ' (dirty)' : ''}
- Local: server ${String(PERF_PORTS.server)}, Admin ${String(PERF_PORTS.admin)}, Customer ${String(PERF_PORTS.customer)} (\`next start\`), simulator paused, DB perf.db seed lại
- ${String(runs)} lượt mỗi trang, tuần tự; lượt median chọn bằng \`computeMedianRun\` của Lighthouse (gần median FCP và TTI nhất)
- \`benchmarkIndex\`: điểm CPU Lighthouse tự đo đầu mỗi lượt (càng cao càng nhanh); min–max lệch nhiều giữa các lượt hay giữa các trang nghĩa là máy bận lúc đo

${table(
  [
    'Trang',
    'Lượt hợp lệ',
    'Performance',
    'Performance (median, min–max)',
    'Accessibility',
    'Accessibility (median, min–max)',
    'Best Practices',
    'Best Practices (median, min–max)',
    'FCP',
    'LCP',
    'TBT',
    'CLS',
    'benchmarkIndex (median, min–max)',
  ],
  rows,
)}

${problems.length > 0 ? `Lượt bị loại:\n\n${problems.map((p) => `- ${p}`).join('\n')}\n` : 'Không có lượt nào bị loại.\n'}
Báo cáo HTML/JSON từng lượt: \`${path.relative(PERF_ROOT, outDir)}/\`.
`;
writeFileSync(path.join(outDir, 'summary.md'), md);
console.log(`\n${md}`);
console.log(`[perf] Kết quả: ${path.join(outDir, 'summary.md')}`);
