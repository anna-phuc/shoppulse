/**
 * Kịch bản burst 10 giây (T21, D-124): đếm commit và `actualDuration` của bảng Orders và các khối
 * Overview (`RenderCounter`), batch bật (250 ms) so với tắt (0 ms).
 *
 * Cần bản `pnpm -F @shoppulse/perf build:profile` (Profiler chỉ đo ở bản có profiling). Script tự dựng
 * server/Admin ở cổng 4400/3400, đăng nhập một lần, rồi mỗi lượt:
 *   F5 ở Settings → bật "Bộ đếm render", đặt "Batch sự kiện" → sang trang đo bằng menu (không F5, vì
 *   F5 đưa batch về 250) → chờ dữ liệu thật → đặt CPU throttle → đặt lại bộ đếm → POST burst → đúng
 *   `--duration-ms` → đọc số → POST paused → chờ trang nhận `simulator:mode` paused.
 *
 *   node src/render-burst.ts [--runs 5] [--cpu 4] [--page-size 20] [--pages orders,overview]
 *                            [--duration-ms 10000] [--headed] [--reduced-motion]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { chromium, type CDPSession, type Page } from '@playwright/test';

import {
  parseRenderBurstArgs,
  runOrder,
  type BurstPage,
  type RenderBurstOptions,
} from './lib/args.ts';
import {
  burstTables,
  summarizeBurst,
  type BurstRun,
  type CommitSummary,
} from './lib/burstSummary.ts';
import {
  ADMIN_URL,
  DEMO,
  PERF_PORTS,
  RESULTS_DIR,
  SERVER_URL,
  adminAccessToken,
  setSimulatorMode,
  startPerfEnv,
  type PerfEnv,
} from './lib/env.ts';
import { gitState, machineInfo, readBuildMarker } from './lib/machine.ts';
import { describe, formatDescribed } from './lib/stats.ts';

type PerfBridge = {
  reset: () => void;
  snapshot: () => { profiler: string; enabled: boolean; byId: Record<string, CommitSummary> };
  isEnabled: () => boolean;
};

type Probe = {
  running: boolean;
  frames: number;
  loaf: Array<{ duration: number; blocking: number }>;
  startedAt: number;
};

declare global {
  interface Window {
    __SHOPPULSE_PERF__?: PerfBridge;
    __perfProbe?: Probe;
  }
}

const options = parseRenderBurstArgs(process.argv.slice(2));

const PAGE_TARGET: Record<BurstPage, { label: string; path: string }> = {
  orders: { label: 'Đơn hàng', path: '/admin/orders' },
  overview: { label: 'Tổng quan', path: '/admin' },
};

/** Đếm sự kiện Socket.IO trang nhận (`42["tên",…]`), chỉ trong lúc đang đếm. */
function frameCounter(page: Page) {
  let counting = false;
  let counts: Record<string, number> = {};
  const waiters = new Set<(name: string, payload: string) => boolean>();
  page.on('websocket', (ws) => {
    if (!ws.url().includes('/socket.io/')) return;
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const name = /^42\d*\["([^"]+)"/.exec(payload)?.[1];
      if (!name) return;
      if (counting) counts[name] = (counts[name] ?? 0) + 1;
      for (const waiter of waiters) if (waiter(name, payload)) waiters.delete(waiter);
    });
  });
  return {
    start() {
      counts = {};
      counting = true;
    },
    stop(): Record<string, number> {
      counting = false;
      return counts;
    },
    /** Chờ một frame thoả điều kiện (sự kiện, không phải thời gian). */
    waitFor(match: (name: string, payload: string) => boolean, timeoutMs: number): Promise<void> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters.delete(waiter);
          reject(new Error(`không nhận được frame mong đợi sau ${String(timeoutMs)} ms`));
        }, timeoutMs);
        const waiter = (name: string, payload: string) => {
          if (!match(name, payload)) return false;
          clearTimeout(timer);
          resolve();
          return true;
        };
        waiters.add(waiter);
      });
    },
  };
}

async function setSwitch(page: Page, name: string, on: boolean): Promise<void> {
  const toggle = page.getByRole('switch', { name, exact: true });
  if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click();
  await page.waitForFunction(
    ({ label, want }) => {
      const el = [...document.querySelectorAll('[role="switch"]')].find((node) => {
        const id = node.getAttribute('aria-labelledby');
        return id !== null && document.getElementById(id)?.textContent?.trim() === label;
      });
      return el?.getAttribute('aria-checked') === String(want);
    },
    { label: name, want: on },
  );
}

async function waitForData(page: Page, target: BurstPage, pageSize: number): Promise<void> {
  if (target === 'orders') {
    // `.ant-table-row`: dòng dữ liệu của AntD Table (dòng giữ chỗ lúc tải không có class này), chờ đủ
    // một trang có mã đơn thật.
    await page.waitForFunction((size) => {
      const rows = document.querySelectorAll('tr.ant-table-row');
      return rows.length >= size && /SP\d+/.test(rows[0]?.textContent ?? '');
    }, pageSize);
    return;
  }
  // Overview: feed có dòng và biểu đồ recharts đã thay Skeleton (`.recharts-surface` là SVG của
  // recharts, không có role riêng).
  await page.locator('[data-block="live-feed"] ol li').first().waitFor();
  await page.locator('[data-block="revenue-chart"] .recharts-surface').first().waitFor();
}

async function ordersTotal(token: string): Promise<number> {
  const res = await fetch(`${SERVER_URL}/orders?pageSize=10`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const body = (await res.json()) as { total?: number };
  return body.total ?? -1;
}

async function measureRun(args: {
  page: Page;
  cdp: CDPSession;
  frames: ReturnType<typeof frameCounter>;
  env: PerfEnv;
  token: string;
  target: BurstPage;
  batch: 'on' | 'off';
  warmup: boolean;
  options: RenderBurstOptions;
}): Promise<BurstRun & { ordersAtStart: number; serverBurstLog: string[]; startedAt: string }> {
  const { page, cdp, frames, env, token, target, batch, warmup } = args;
  await page.goto('/admin/settings');
  await page.getByText('Live', { exact: true }).waitFor();
  await setSwitch(page, 'Bộ đếm render', true);
  await setSwitch(page, 'Batch sự kiện', batch === 'on');
  await page.getByRole('link', { name: PAGE_TARGET[target].label, exact: true }).click();
  await page.waitForURL((url) => url.pathname === PAGE_TARGET[target].path);
  if (target === 'orders' && args.options.pageSize !== 20) {
    // Đổi cỡ trang qua History API (Next đồng bộ `useSearchParams`, D-046), không F5 để giữ batch.
    await page.evaluate((size) => {
      window.history.pushState(null, '', `/admin/orders?pageSize=${String(size)}`);
    }, args.options.pageSize);
  }
  await waitForData(page, target, target === 'orders' ? args.options.pageSize : 1);

  const profiler = await page.evaluate(() => window.__SHOPPULSE_PERF__?.snapshot().profiler);
  if (profiler !== 'active') {
    throw new Error(
      `Profiler không đo (trạng thái: ${String(profiler)}). Cần bản build có --profile: pnpm -F @shoppulse/perf build:profile`,
    );
  }
  const enabled = await page.evaluate(() => window.__SHOPPULSE_PERF__?.isEnabled());
  if (enabled !== true) throw new Error('Bộ đếm render chưa bật');

  const ordersAtStart = await ordersTotal(token);
  const logStart = env.serverLog.length;
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: args.options.cpu });
  await page.evaluate(() => {
    const probe: Probe = { running: true, frames: 0, loaf: [], startedAt: performance.now() };
    window.__perfProbe = probe;
    new PerformanceObserver((list) => {
      if (!probe.running) return;
      for (const entry of list.getEntries()) {
        const blocking = (entry as PerformanceEntry & { blockingDuration?: number })
          .blockingDuration;
        probe.loaf.push({ duration: entry.duration, blocking: blocking ?? 0 });
      }
    }).observe({ type: 'long-animation-frame', buffered: false });
    const tick = () => {
      if (!probe.running) return;
      probe.frames += 1;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.__SHOPPULSE_PERF__?.reset();
  });
  frames.start();
  const startedAt = new Date().toISOString();
  await setSimulatorMode(token, 'burst');
  // Thời lượng cửa sổ đo là một phần của kịch bản ("burst 10 giây", T21), không phải chờ cho ổn định.
  await new Promise((resolve) => setTimeout(resolve, args.options.durationMs));
  const measured = await page.evaluate(() => {
    const probe = window.__perfProbe;
    if (probe) probe.running = false;
    const snapshot = window.__SHOPPULSE_PERF__?.snapshot();
    return {
      byId: snapshot?.byId ?? {},
      frames: probe?.frames ?? 0,
      loaf: probe?.loaf ?? [],
      elapsedMs: probe ? performance.now() - probe.startedAt : 0,
    };
  });
  const eventsByName = frames.stop();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  // Dừng burst và chờ trang nhận `simulator:mode` paused (sự kiện), để lượt sau bắt đầu từ trạng thái yên.
  const pausedSeen = frames.waitFor(
    (name, payload) => name === 'simulator:mode' && payload.includes('"paused"'),
    30_000,
  );
  await setSimulatorMode(token, 'paused');
  await pausedSeen;

  const byId: Record<string, CommitSummary> = {};
  for (const [id, s] of Object.entries(measured.byId)) {
    byId[id] = {
      commits: s.commits,
      totalActualMs: s.totalActualMs,
      maxActualMs: s.maxActualMs,
      over16ms: s.over16ms,
    };
  }
  return {
    page: target,
    batch,
    warmup,
    startedAt,
    ordersAtStart,
    orderEvents: (eventsByName['order:created'] ?? 0) + (eventsByName['order:updated'] ?? 0),
    eventsByName,
    byId,
    loafCount: measured.loaf.length,
    loafDurationMs: measured.loaf.reduce((sum, entry) => sum + entry.duration, 0),
    loafBlockingMs: measured.loaf.reduce((sum, entry) => sum + entry.blocking, 0),
    rafFrames: measured.frames,
    elapsedMs: measured.elapsedMs,
    serverBurstLog: env.serverLog
      .slice(logStart)
      .filter((line) => line.includes('simulator burst:')),
  };
}

const marker = readBuildMarker();
if (!marker?.profile) {
  console.warn(
    '[perf] Bản build gần nhất của @shoppulse/perf không có --profile; script sẽ dừng nếu Profiler không đo.',
  );
}

const env = await startPerfEnv(['admin']);
const browser = await chromium.launch({ channel: 'chromium', headless: !options.headed });
const chromiumVersion = browser.version();
const runs: Awaited<ReturnType<typeof measureRun>>[] = [];
try {
  const context = await browser.newContext({
    baseURL: ADMIN_URL,
    viewport: { width: 1280, height: 800 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: options.reducedMotion ? 'reduce' : 'no-preference',
  });
  const page = await context.newPage();
  const frames = frameCounter(page);
  const cdp = await context.newCDPSession(page);

  // Đăng nhập một lần bằng UI; các lượt sau F5 và khôi phục phiên qua cookie refresh.
  await page.goto('/admin/login?next=%2Fadmin%2Fsettings');
  await page.getByRole('button', { name: 'Dùng tài khoản demo' }).click();
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/admin/settings');
  const token = await adminAccessToken();

  for (const target of options.pages) {
    const order = runOrder(options.runs);
    for (const [index, step] of order.entries()) {
      const label = `${target} batch ${step.batch}${step.warmup ? ' (khởi động)' : ''}`;
      console.log(`[perf] ${String(index + 1)}/${String(order.length)} ${label}`);
      const result = await measureRun({ page, cdp, frames, env, token, target, ...step, options });
      const primary = target === 'orders' ? 'orders-table' : 'overview';
      console.log(
        `[perf]   ${String(result.byId[primary]?.commits ?? 0)} commit, ${(result.byId[primary]?.totalActualMs ?? 0).toFixed(1)} ms, ${String(result.orderEvents)} sự kiện đơn`,
      );
      runs.push(result);
    }
  }
} finally {
  await browser.close();
  await env.stop();
}

const git = gitState();
const conditions = {
  machine: machineInfo(),
  chromium: chromiumVersion,
  headless: !options.headed,
  cpuThrottle: options.cpu,
  viewport: '1280×800',
  reducedMotion: options.reducedMotion,
  pageSize: options.pageSize,
  durationMs: options.durationMs,
  runsPerCondition: options.runs,
  order: 'khởi động + xen kẽ bật/tắt',
  build: marker,
  git,
  ports: PERF_PORTS,
  db: 'apps/server/perf.db, db:reset đầu phiên (seed cố định)',
  simulator: 'paused lúc khởi động; burst qua POST /simulator/mode, paused sau cửa sổ đo',
  account: DEMO.admin.email,
};
const summaries = summarizeBurst(runs);
const stamp = new Date().toISOString().replaceAll(':', '-');
mkdirSync(RESULTS_DIR, { recursive: true });
const base = path.join(RESULTS_DIR, `${stamp}-render-burst`);
writeFileSync(`${base}.json`, `${JSON.stringify({ conditions, runs, summaries }, null, 2)}\n`);

const serverRates = runs
  .flatMap((run) => run.serverBurstLog)
  .map((line) => Number(/(\d+) sự kiện\/giây/.exec(line)?.[1]))
  .filter((rate) => Number.isFinite(rate));
const md = `# render-burst ${stamp}

## Điều kiện

- Máy: ${conditions.machine.model ?? ''} ${conditions.machine.cpu}, ${String(conditions.machine.cores)} nhân, ${String(conditions.machine.memoryGb)} GB, ${conditions.machine.os}
- Nguồn: ${conditions.machine.power ?? 'không rõ'}; Low Power Mode: ${String(conditions.machine.lowPowerMode)}
- Node ${conditions.machine.node}, Chromium ${conditions.chromium} (${conditions.headless ? 'headless' : 'headed'})
- Build: ${marker ? `${marker.profile ? 'next build --profile' : 'KHÔNG profile'}, demo tools, ${marker.builtAt}, git ${marker.gitHead}${marker.gitDirty ? ' (dirty)' : ''}` : 'không rõ'}; git lúc đo ${git.head}${git.dirty ? ' (dirty)' : ''}
- CPU throttle ${String(options.cpu)}×, viewport 1280×800, reduced motion: ${String(options.reducedMotion)}, pageSize ${String(options.pageSize)}
- Cửa sổ đo ${String(options.durationMs)} ms đầu của burst; ${String(options.runs)} lượt mỗi điều kiện + 1 lượt khởi động mỗi trang, xen kẽ bật/tắt
- Cổng server ${String(PERF_PORTS.server)}, Admin ${String(PERF_PORTS.admin)}; DB perf.db seed lại đầu phiên; đơn lúc bắt đầu: ${runs.map((r) => String(r.ordersAtStart)).join(', ')}
- Simulator theo log server: ${serverRates.length > 0 ? `${formatDescribed(describe(serverRates))} sự kiện/giây (${String(serverRates.length)} giây có log)` : 'không có log'}

Số là median (min–max) của các lượt không phải khởi động. ⚠ = (max − min)/median > 20%: đo lại.

${burstTables(summaries)}
`;
writeFileSync(`${base}.md`, md);
console.log(`\n${md}`);
console.log(`[perf] Kết quả: ${base}.md và .json`);
console.log('[perf] Đo xong nhớ chạy "pnpm build" lại (bản đo đã ghi đè .next).');
