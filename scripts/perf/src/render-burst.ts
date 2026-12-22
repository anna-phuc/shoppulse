/**
 * Kịch bản burst 10 giây (T21, D-124): đếm commit và `actualDuration` của bảng Orders và các khối
 * Overview (`RenderCounter`), batch bật (250 ms) so với tắt (0 ms).
 *
 * Cần bản `pnpm -F @shoppulse/perf build:profile` (Profiler chỉ đo ở bản có profiling). Script tự dựng
 * server/Admin ở cổng 4400/3400, đăng nhập một lần, rồi mỗi lượt:
 *   F5 ở Settings → bật "Bộ đếm render", đặt "Batch sự kiện" → sang trang đo bằng menu (không F5, vì
 *   F5 đưa batch về 250) → chờ dữ liệu thật → đặt CPU throttle → đặt lại bộ đếm → POST burst → đúng
 *   `--duration-ms` → POST paused ngay → chờ trang nhận `simulator:mode` paused → đọc số, chỉ giữ
 *   commit/rAF/LoAF trong `[resetAt, resetAt + duration]` theo đồng hồ của trang (`clipToWindow`).
 *
 *   node src/render-burst.ts [--runs 5] [--cpu 4] [--page-size 20] [--pages orders,overview]
 *                            [--duration-ms 10000] [--headed] [--reduced-motion]
 *                            [--baseline-runs 2] [--no-hud]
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
  HIGHLIGHT_EXPIRED,
  LAG_THRESHOLD_MS,
  actionTable,
  baselineTable,
  burstTables,
  isLagging,
  runTable,
  summarizeBaseline,
  summarizeBurst,
  type BurstRun,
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
import {
  appVersions,
  collectWarnings,
  formatVersions,
  gitState,
  machineInfo,
  readBuildMarker,
} from './lib/machine.ts';
import { warningsSection } from './lib/warnings.ts';
import {
  clipToWindow,
  type WindowAction,
  type WindowEvent,
  type WindowLoaf,
  type WindowSample,
} from './lib/measureWindow.ts';
import { describe, formatDescribed } from './lib/stats.ts';

type PerfBridge = {
  reset: () => void;
  snapshot: () => {
    profiler: string;
    enabled: boolean;
    resetAt: number;
    samples: WindowSample[];
  };
  isEnabled: () => boolean;
};

type Probe = {
  running: boolean;
  rafTimes: number[];
  loaf: WindowLoaf[];
  startedAt: number;
};

declare global {
  interface Window {
    __SHOPPULSE_PERF__?: PerfBridge;
    __perfProbe?: Probe;
    /** Mốc (`performance.now()`) trang xử lý frame `simulator:mode` paused; xem `trackSocketFrames`. */
    __perfPausedAt?: number[];
    /** Sự kiện Socket.IO trang xử lý; xem `trackSocketFrames`. */
    __perfEvents?: WindowEvent[];
    /** Action Redux tới reducer; xem `countReduxActions`. */
    __perfActions?: WindowAction[];
    __REDUX_DEVTOOLS_EXTENSION_COMPOSE__?: (...args: unknown[]) => unknown;
  }
}

/**
 * Chạy trước mã của trang: đếm action Redux qua móc devtools mà `configureStore` của RTK đọc khi
 * `devTools` bật (mặc định). Thêm một enhancer trong cùng, ghi `type` và mốc của mọi action tới
 * reducer, rồi chuyển tiếp nguyên vẹn. Chỉ đo, không sửa app.
 */
function countReduxActions(): void {
  type Store = { dispatch: (action: { type?: unknown }) => unknown };
  type CreateStore = (...args: unknown[]) => Store;
  type Enhancer = (next: CreateStore) => CreateStore;
  const counter: Enhancer =
    (next) =>
    (...args) => {
      const store = next(...args);
      const dispatch = (action: { type?: unknown }) => {
        if (typeof action.type === 'string') {
          (window.__perfActions ??= []).push({ type: action.type, time: performance.now() });
        }
        return store.dispatch(action);
      };
      return { ...store, dispatch };
    };
  const compose =
    (enhancers: readonly Enhancer[]): Enhancer =>
    (createStore) =>
      enhancers.reduceRight<CreateStore>((acc, enhancer) => enhancer(acc), createStore);
  window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ = (...args: unknown[]) => {
    // RTK gọi `compose(options)(...enhancers)`; redux cổ điển gọi `compose(...enhancers)`.
    if (args.length === 1 && typeof args[0] === 'object') {
      return (...enhancers: Enhancer[]) => compose([...enhancers, counter]);
    }
    return compose([...(args as Enhancer[]), counter]);
  };
}

/**
 * Chạy trước mã của trang: mọi WebSocket ghi lại tên và mốc của từng sự kiện Socket.IO (`42["tên",…]`)
 * lúc main thread xử lý frame, và riêng mốc của `simulator:mode` paused. Listener gắn trong
 * constructor nên chạy cùng task với handler của socket.io (ngay trước nó), tức là đúng lúc trang
 * "nhận" sự kiện. Chỉ đo, không đổi hành vi socket.
 */
function trackSocketFrames(): void {
  const Native = window.WebSocket;
  window.WebSocket = class extends Native {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener('message', (event: MessageEvent) => {
        const data: unknown = event.data;
        if (typeof data !== 'string') return;
        const time = performance.now();
        const name = /^42\d*\["([^"]+)"/.exec(data)?.[1];
        if (name) (window.__perfEvents ??= []).push({ name, time });
        if (name === 'simulator:mode' && data.includes('"paused"')) {
          (window.__perfPausedAt ??= []).push(time);
        }
      });
    }
  };
}

const options = parseRenderBurstArgs(process.argv.slice(2));
/** Khớp `PERF_HUD_HIDDEN_KEY` trong `apps/admin/src/features/perf/perfToggle.ts` (script không import app). */
const PERF_HUD_HIDDEN_KEY = 'shoppulse.admin.perfHud.hidden';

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

const orderCount = (byName: Record<string, number>) =>
  (byName['order:created'] ?? 0) + (byName['order:updated'] ?? 0);

/** Mốc cuối cửa sổ → lần đầu trang xử lý `paused` sau mốc đó (cùng đồng hồ của trang). */
function pausedLag(
  measured: { resetAt: number; pausedAt: readonly number[] },
  durationMs: number,
): number | null {
  const end = measured.resetAt + durationMs;
  const first = measured.pausedAt.find((t) => t >= end);
  return first === undefined ? null : first - end;
}

async function measureRun(args: {
  page: Page;
  cdp: CDPSession;
  frames: ReturnType<typeof frameCounter>;
  env: PerfEnv;
  token: string;
  target: BurstPage;
  kind: BurstRun['kind'];
  batch: 'on' | 'off';
  warmup: boolean;
  options: RenderBurstOptions;
}): Promise<
  BurstRun & {
    ordersAtStart: number;
    serverBurstLog: string[];
    startedAt: string;
    framesSeenByNode: Record<string, number>;
  }
> {
  const { page, cdp, frames, env, token, target, kind, batch, warmup } = args;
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
  const hudShown = await page.getByRole('complementary', { name: 'Bộ đếm render' }).isVisible();
  if (hudShown !== args.options.hud) {
    throw new Error(
      `HUD ${hudShown ? 'đang hiện' : 'không hiện'} nhưng --no-hud là ${String(!args.options.hud)}`,
    );
  }

  const ordersAtStart = await ordersTotal(token);
  const logStart = env.serverLog.length;
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: args.options.cpu });
  await page.evaluate(() => {
    const probe: Probe = { running: true, rafTimes: [], loaf: [], startedAt: performance.now() };
    window.__perfProbe = probe;
    new PerformanceObserver((list) => {
      if (!probe.running) return;
      for (const entry of list.getEntries()) {
        const blocking = (entry as PerformanceEntry & { blockingDuration?: number })
          .blockingDuration;
        probe.loaf.push({
          startTime: entry.startTime,
          duration: entry.duration,
          blocking: blocking ?? 0,
        });
      }
    }).observe({ type: 'long-animation-frame', buffered: false });
    const tick = (time: number) => {
      if (!probe.running) return;
      probe.rafTimes.push(time);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.__perfPausedAt = [];
    window.__perfEvents = [];
    window.__perfActions = [];
    window.__SHOPPULSE_PERF__?.reset();
  });
  // Mốc đầu cửa sổ phía Node: ngay sau khi trang đặt lại bộ đếm (lúc này trang còn yên).
  const windowStart = Date.now();
  frames.start();
  const startedAt = new Date().toISOString();
  // Lượt nền: simulator đã paused, không gửi gì; đo commit không do sự kiện trong cùng cửa sổ.
  if (kind === 'burst') await setSimulatorMode(token, 'burst');
  // Thời lượng cửa sổ đo là một phần của kịch bản ("burst 10 giây", T21), không phải chờ cho ổn định.
  // Hết cửa sổ thì dừng đếm frame và gửi paused NGAY, không đợi trang (main thread có thể đang bão hoà).
  await new Promise((resolve) =>
    setTimeout(resolve, Math.max(0, windowStart + args.options.durationMs - Date.now())),
  );
  // Số frame Node thấy qua CDP chỉ để đối chiếu (JSON); bảng dùng sự kiện trang xử lý trong cửa sổ.
  const framesSeenByNode = frames.stop();
  if (kind === 'burst') {
    const pausedSeen = frames.waitFor(
      (name, payload) => name === 'simulator:mode' && payload.includes('"paused"'),
      30_000,
    );
    await setSimulatorMode(token, 'paused');
    // Chờ trang nhận `simulator:mode` paused (sự kiện) rồi mới đọc số; phần sau mốc cuối bị lọc bỏ.
    await pausedSeen;
  }
  const measured = await page.evaluate(() => {
    const probe = window.__perfProbe;
    if (probe) probe.running = false;
    const snapshot = window.__SHOPPULSE_PERF__?.snapshot();
    return {
      resetAt: snapshot?.resetAt ?? 0,
      samples: snapshot?.samples ?? [],
      rafTimes: probe?.rafTimes ?? [],
      loaf: probe?.loaf ?? [],
      pausedAt: window.__perfPausedAt ?? [],
      actions: window.__perfActions ?? [],
      events: window.__perfEvents ?? [],
      elapsedMs: probe ? performance.now() - probe.startedAt : 0,
    };
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  const clipped = clipToWindow({
    resetAt: measured.resetAt,
    durationMs: args.options.durationMs,
    samples: measured.samples.map((s) => ({
      id: s.id,
      phase: s.phase,
      commitTime: s.commitTime,
      actualDuration: s.actualDuration,
    })),
    rafTimes: measured.rafTimes,
    loaf: measured.loaf,
    actions: measured.actions,
    events: measured.events,
  });
  return {
    page: target,
    kind,
    batch,
    warmup,
    startedAt,
    ordersAtStart,
    orderEvents: orderCount(clipped.eventsByName),
    eventsByName: clipped.eventsByName,
    orderBacklog: orderCount(clipped.backlogByName),
    framesSeenByNode,
    byId: clipped.byId,
    loafCount: clipped.loafCount,
    loafDurationMs: clipped.loafDurationMs,
    loafBlockingMs: clipped.loafBlockingMs,
    rafFrames: clipped.rafFrames,
    droppedCommits: clipped.droppedCommits,
    durationMs: args.options.durationMs,
    elapsedMs: measured.elapsedMs,
    pausedLagMs: kind === 'burst' ? pausedLag(measured, args.options.durationMs) : null,
    actions: clipped.actions,
    causes: clipped.causes,
    nestedUpdates: clipped.nestedUpdates,
    serverBurstLog: env.serverLog
      .slice(logStart)
      .filter((line) => line.includes('simulator burst:')),
  };
}

const marker = readBuildMarker();
// In ngay lúc bắt đầu (còn kịp Ctrl+C), kiểm lại lúc kết thúc (cắm/rút sạc giữa chừng).
const startWarnings = collectWarnings('profile');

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
  await context.addInitScript(trackSocketFrames);
  // `--no-hud`: Admin vẫn đo nhưng không hiện HUD (khoá `PERF_HUD_HIDDEN_KEY` của features/perf).
  await context.addInitScript(
    ({ key, hidden }) => {
      try {
        if (hidden) window.sessionStorage.setItem(key, 'true');
        else window.sessionStorage.removeItem(key);
      } catch {
        // about:blank và trang khác origin không có sessionStorage.
      }
    },
    { key: PERF_HUD_HIDDEN_KEY, hidden: !options.hud },
  );
  await context.addInitScript(countReduxActions);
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
    const order: Array<{ kind: BurstRun['kind']; batch: 'on' | 'off'; warmup: boolean }> = [];
    const steps = runOrder(options.runs).map((step) => ({ kind: 'burst' as const, ...step }));
    order.push(...steps.filter((step) => step.warmup));
    // Nền ngay sau khởi động (trang đã nóng, DB chưa lớn thêm bởi các lượt burst).
    for (let i = 0; i < options.baselineRuns; i++) {
      order.push({ kind: 'baseline', batch: 'on', warmup: false });
    }
    order.push(...steps.filter((step) => !step.warmup));
    for (const [index, step] of order.entries()) {
      const label =
        step.kind === 'baseline'
          ? `${target} nền (simulator paused)`
          : `${target} batch ${step.batch}${step.warmup ? ' (khởi động)' : ''}`;
      console.log(`[perf] ${String(index + 1)}/${String(order.length)} ${label}`);
      const result = await measureRun({ page, cdp, frames, env, token, target, ...step, options });
      const primary = target === 'orders' ? 'orders-table' : 'overview';
      console.log(
        `[perf]   ${String(result.byId[primary]?.commits ?? 0)} commit, ${(result.byId[primary]?.totalActualMs ?? 0).toFixed(1)} ms, ${String(result.orderEvents)} sự kiện đơn (tồn ${String(result.orderBacklog)}); trễ đọc số ${(result.elapsedMs - result.durationMs).toFixed(0)} ms, paused → trang ${result.pausedLagMs === null ? 'không ghi nhận' : `${result.pausedLagMs.toFixed(0)} ms`}${isLagging(result) ? ' ⏱' : ''}`,
      );
      runs.push(result);
    }
  }
} finally {
  await browser.close();
  await env.stop();
}

const git = gitState();
const warnings = [...new Set([...startWarnings, ...collectWarnings('profile')])];
const conditions = {
  machine: machineInfo(),
  chromium: chromiumVersion,
  admin: appVersions('admin'),
  headless: !options.headed,
  cpuThrottle: options.cpu,
  viewport: '1280×800',
  reducedMotion: options.reducedMotion,
  pageSize: options.pageSize,
  durationMs: options.durationMs,
  runsPerCondition: options.runs,
  order: 'khởi động bật + tắt, nền (paused), rồi ABBA',
  baselineRuns: options.baselineRuns,
  hud: options.hud,
  build: marker,
  git,
  ports: PERF_PORTS,
  db: 'apps/server/perf.db, db:reset đầu phiên (seed cố định)',
  simulator: 'paused lúc khởi động; burst qua POST /simulator/mode, paused sau cửa sổ đo',
  account: DEMO.admin.email,
};
const summaries = summarizeBurst(runs);
const baselines = summarizeBaseline(runs);
const stamp = new Date().toISOString().replaceAll(':', '-');
mkdirSync(RESULTS_DIR, { recursive: true });
const base = path.join(RESULTS_DIR, `${stamp}-render-burst`);
writeFileSync(
  `${base}.json`,
  `${JSON.stringify({ conditions, warnings, runs, summaries, baselines }, null, 2)}\n`,
);

const serverRates = runs
  .flatMap((run) => run.serverBurstLog)
  .map((line) => Number(/(\d+) sự kiện\/giây/.exec(line)?.[1]))
  .filter((rate) => Number.isFinite(rate));
const md = `# render-burst ${stamp}

${warningsSection(warnings)}

## Điều kiện

- Máy: ${conditions.machine.model ?? ''} ${conditions.machine.cpu}, ${String(conditions.machine.cores)} nhân, ${String(conditions.machine.memoryGb)} GB, ${conditions.machine.os}
- Nguồn: ${conditions.machine.power ?? 'không rõ'}; Low Power Mode: ${String(conditions.machine.lowPowerMode)}
- Node ${conditions.machine.node}, Chromium ${conditions.chromium} (${conditions.headless ? 'headless' : 'headed'}); Admin: ${formatVersions(conditions.admin)}
- Build: ${marker ? `${marker.profile ? 'next build --profile' : 'KHÔNG profile'}, demo tools, ${marker.builtAt}, git ${marker.gitHead}${marker.gitDirty ? ' (dirty)' : ''}` : 'không rõ'}; git lúc đo ${git.head}${git.dirty ? ' (dirty)' : ''}
- HUD: ${options.hud ? 'hiện' : 'ẩn (--no-hud), vẫn đo'}
- CPU throttle ${String(options.cpu)}×, viewport 1280×800, reduced motion: ${String(options.reducedMotion)}, pageSize ${String(options.pageSize)}
- Cửa sổ đo ${String(options.durationMs)} ms đầu của burst; ${String(options.runs)} lượt mỗi điều kiện + 1 lượt khởi động mỗi điều kiện, thứ tự ABBA (bật, tắt, tắt, bật); ${String(options.baselineRuns)} lượt nền mỗi trang
- Cổng server ${String(PERF_PORTS.server)}, Admin ${String(PERF_PORTS.admin)}; DB perf.db seed lại đầu phiên; đơn lúc bắt đầu: ${runs.map((r) => String(r.ordersAtStart)).join(', ')}
- Simulator theo log server: ${serverRates.length > 0 ? `${formatDescribed(describe(serverRates))} sự kiện/giây (${String(serverRates.length)} giây có log)` : 'không có log'}

Số là median (min–max) của các lượt không phải khởi động. ⚠ = (max − min)/median > 20% và
max − min ≥ 5 (tỉ lệ commit/sự kiện: ≥ 0,05): đo lại.
Mọi tổng chỉ tính commit, rAF, LoAF trong đúng ${String(options.durationMs)} ms đầu (đồng hồ của trang).
⏱ = lượt trễ > ${String(LAG_THRESHOLD_MS)} ms (đọc số hoặc nhận paused), hoặc trang không ghi nhận paused:
số vẫn thuộc đúng cửa sổ, còn độ trễ cho thấy main thread bão hoà.

${burstTables(summaries)}

## Action Redux trong cửa sổ (burst)

Mỗi action làm đổi state mà vùng đang hiện đọc gây (ít nhất) một commit. "Hết highlight" là
\`${HIGHLIGHT_EXPIRED}\` của \`useHighlightedOrders\` (2 giây sau mỗi lô có \`order:created\`).

${actionTable(summaries)}

## Nền: simulator paused ${String(options.durationMs)} ms

${baselines.length > 0 ? baselineTable(baselines) : 'Không chạy (--baseline-runs 0).'}

## Từng lượt

${runTable(runs)}
`;
writeFileSync(`${base}.md`, md);
console.log(`\n${md}`);
console.log(`[perf] Kết quả: ${base}.md và .json`);
console.log('[perf] Đo xong nhớ chạy "pnpm build" lại (bản đo đã ghi đè .next).');
