/**
 * Môi trường đo (D-124): server + 2 app Next bản production build, ở cổng riêng, DB riêng.
 *
 * - Cổng 4400 (server), 3400 (Admin), 3401 (Customer): khác dev (4000/3000/3001) và E2E
 *   (4300/3300/3301). Cookie `localhost` không tách theo cổng (D-110): không chạy song song với dev
 *   hay E2E.
 * - Server gọi thẳng `node dist/index.js` (không qua `pnpm start`, lệnh đó nạp `.env`), `NODE_ENV`
 *   development, `SIMULATOR_MODE=paused` (không có đơn tự sinh trước khi đo), DB `apps/server/perf.db`
 *   (`*.db` đã bị `.gitignore` chặn), `db:reset` mỗi lần dựng, `JWT_SECRET` sinh ngẫu nhiên, không in.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
export const PERF_ROOT = path.join(REPO_ROOT, 'scripts/perf');
export const RESULTS_DIR = path.join(PERF_ROOT, 'results');

export const PERF_PORTS = { server: 4400, admin: 3400, customer: 3401 } as const;
export const SERVER_URL = `http://localhost:${String(PERF_PORTS.server)}`;
export const ADMIN_URL = `http://localhost:${String(PERF_PORTS.admin)}`;
export const CUSTOMER_URL = `http://localhost:${String(PERF_PORTS.customer)}`;
export const PERF_DATABASE_URL = 'file:./perf.db';

/** Tài khoản demo của seed (`apps/server/prisma/seed.ts`), như `e2e/support/server.ts`. */
export const DEMO = {
  admin: { email: 'admin@shoppulse.dev', password: 'Admin@12345' },
  customer: { email: 'khach@shoppulse.dev', password: 'Khach@12345' },
} as const;

export type App = 'admin' | 'customer';

type Proc = { name: string; child: ChildProcess };

export type PerfEnv = {
  /** Toàn bộ stdout của server (log simulator "simulator burst: N sự kiện/giây"). */
  serverLog: string[];
  stop: () => Promise<void>;
};

function assertBuilt(): void {
  const missing = [
    ['apps/server/dist/index.js', 'server'],
    ['apps/admin/.next/BUILD_ID', 'admin'],
    ['apps/customer/.next/BUILD_ID', 'customer'],
  ].filter(([file]) => !existsSync(path.join(REPO_ROOT, file as string)));
  if (missing.length > 0) {
    throw new Error(
      `Chưa build: ${missing.map(([, name]) => name).join(', ')}. Chạy pnpm -F @shoppulse/perf build:deploy (hoặc build:profile) trước.`,
    );
  }
}

async function waitForUrl(url: string, timeoutMs: number, proc: Proc): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (proc.child.exitCode !== null) {
      throw new Error(
        `${proc.name} đã thoát (mã ${String(proc.child.exitCode)}) trước khi sẵn sàng`,
      );
    }
    try {
      const res = await fetch(url, { redirect: 'manual' });
      if (res.status < 500) return;
    } catch {
      // Chưa mở cổng.
    }
    if (Date.now() > deadline) throw new Error(`${url} không sẵn sàng sau ${String(timeoutMs)} ms`);
    // Thăm dò sẵn sàng của tiến trình (như webServer của Playwright), không phải chờ cho ổn định.
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function start(
  name: string,
  command: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
): Proc {
  const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  return { name, child };
}

async function stopProc({ child }: Proc): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 5_000);
  await exited;
  clearTimeout(timer);
}

/** Xoá và seed lại `perf.db` (dữ liệu seed có seed cố định nên giống nhau mỗi lần). */
export function resetPerfDb(): void {
  const result = spawnSync('pnpm', ['run', 'db:reset'], {
    cwd: path.join(REPO_ROOT, 'apps/server'),
    env: { ...process.env, NODE_ENV: 'development', DATABASE_URL: PERF_DATABASE_URL },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`db:reset lỗi:\n${result.stdout}\n${result.stderr}`);
  }
}

export async function startPerfEnv(apps: readonly App[] = ['admin', 'customer']): Promise<PerfEnv> {
  assertBuilt();
  resetPerfDb();
  const serverLog: string[] = [];
  const procs: Proc[] = [];
  const stop = async () => {
    await Promise.all(procs.map(stopProc));
  };
  const onSignal = () => {
    void stop().finally(() => process.exit(130));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    const server = start('server', 'node', ['dist/index.js'], path.join(REPO_ROOT, 'apps/server'), {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(PERF_PORTS.server),
      DATABASE_URL: PERF_DATABASE_URL,
      JWT_SECRET: randomBytes(48).toString('base64'),
      ALLOWED_ORIGINS: `${ADMIN_URL},${CUSTOMER_URL}`,
      SIMULATOR_MODE: 'paused',
    });
    procs.push(server);
    server.child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      serverLog.push(...chunk.split('\n').filter((line) => line !== ''));
    });
    server.child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      serverLog.push(...chunk.split('\n').filter((line) => line !== ''));
    });
    await waitForUrl(`${SERVER_URL}/health`, 60_000, server);

    for (const app of apps) {
      const port = app === 'admin' ? PERF_PORTS.admin : PERF_PORTS.customer;
      const proc = start(
        app,
        './node_modules/.bin/next',
        ['start', '--port', String(port)],
        path.join(REPO_ROOT, 'apps', app),
        { ...process.env, NODE_ENV: 'production' },
      );
      procs.push(proc);
      const url = app === 'admin' ? `${ADMIN_URL}/admin/login` : `${CUSTOMER_URL}/login`;
      await waitForUrl(url, 60_000, proc);
    }
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    serverLog,
    stop: async () => {
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
      await stop();
    },
  };
}

/** Access token admin qua `/auth/login` (một lần mỗi phiên đo; giới hạn 5 lần/phút ngoài E2E). */
export async function adminAccessToken(): Promise<string> {
  const res = await fetch(`${SERVER_URL}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...DEMO.admin, audience: 'admin' }),
  });
  if (!res.ok) throw new Error(`/auth/login → ${String(res.status)}: ${await res.text()}`);
  const body = (await res.json()) as { accessToken?: unknown };
  if (typeof body.accessToken !== 'string') throw new Error('/auth/login không trả accessToken');
  return body.accessToken;
}

export async function setSimulatorMode(
  token: string,
  mode: 'normal' | 'burst' | 'paused',
): Promise<void> {
  const res = await fetch(`${SERVER_URL}/simulator/mode`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ mode }),
  });
  if (!res.ok)
    throw new Error(`/simulator/mode ${mode} → ${String(res.status)}: ${await res.text()}`);
}
