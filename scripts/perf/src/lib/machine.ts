/**
 * Điều kiện đo ghi kèm mỗi file kết quả (D-124): máy, nguồn điện, Node, git, bản build.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { REPO_ROOT, RESULTS_DIR } from './env.ts';
import { measurementWarnings } from './warnings.ts';

export const BUILD_MARKER = path.join(RESULTS_DIR, '.last-build.json');

export type BuildMarker = {
  profile: boolean;
  builtAt: string;
  gitHead: string;
  gitDirty: boolean;
  demoTools: boolean;
};

function run(command: string, args: string[]): string | null {
  try {
    return execFileSync(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

export function gitState(root = REPO_ROOT): { head: string; dirty: boolean } {
  const head = run('git', ['-C', root, 'rev-parse', '--short', 'HEAD']) ?? 'unknown';
  const status = run('git', ['-C', root, 'status', '--porcelain']) ?? '';
  return { head, dirty: status !== '' };
}

/** File trong `apps/`, `packages/` khác giữa `head` và cây làm việc hiện tại; `null` nếu git lỗi. */
export function appChangesSince(head: string): string[] | null {
  const out = run('git', ['-C', REPO_ROOT, 'diff', '--name-only', head, '--', 'apps', 'packages']);
  return out === null ? null : out.split('\n').filter((line) => line !== '');
}

export function readBuildMarker(): BuildMarker | null {
  if (!existsSync(BUILD_MARKER)) return null;
  return JSON.parse(readFileSync(BUILD_MARKER, 'utf8')) as BuildMarker;
}

export type Machine = {
  model: string | null;
  cpu: string;
  cores: number;
  memoryGb: number;
  os: string;
  /** Dòng đầu của `pmset -g batt` (macOS): đang cắm sạc hay chạy pin. */
  power: string | null;
  lowPowerMode: boolean | null;
  node: string;
};

export function machineInfo(): Machine {
  const isMac = process.platform === 'darwin';
  const lowPower = isMac ? run('pmset', ['-g']) : null;
  const match = lowPower?.match(/lowpowermode\s+(\d)/);
  return {
    model: isMac ? run('sysctl', ['-n', 'hw.model']) : null,
    cpu: os.cpus()[0]?.model ?? 'unknown',
    cores: os.cpus().length,
    memoryGb: Math.round(os.totalmem() / 1024 ** 3),
    os: isMac
      ? `macOS ${run('sw_vers', ['-productVersion']) ?? ''}`
      : `${os.type()} ${os.release()}`,
    power: isMac ? (run('pmset', ['-g', 'batt'])?.split('\n')[0] ?? null) : null,
    lowPowerMode: match ? match[1] === '1' : null,
    node: process.version,
  };
}

/** Cảnh báo điều kiện đo lúc này, in ngay ra console (`[perf] ⚠ …`) và trả về để ghi vào kết quả. */
export function collectWarnings(expect: 'profile' | 'deploy'): string[] {
  const marker = readBuildMarker();
  const git = gitState();
  const warnings = measurementWarnings({
    machine: machineInfo(),
    marker,
    git,
    appChangesSinceBuild: marker ? appChangesSince(marker.gitHead) : null,
    expect,
  });
  for (const warning of warnings) console.warn(`[perf] ⚠ ${warning}`);
  return warnings;
}

export type AppVersions = { next: string; react: string; reactDom: string };

/** Phiên bản Next/React thật sự cài cho app (đọc `node_modules`, không đọc khoảng semver). */
export function appVersions(app: 'admin' | 'customer', root = REPO_ROOT): AppVersions {
  const version = (pkg: string) => {
    const file = path.join(root, 'apps', app, 'node_modules', pkg, 'package.json');
    if (!existsSync(file)) return 'unknown';
    return (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version ?? 'unknown';
  };
  return { next: version('next'), react: version('react'), reactDom: version('react-dom') };
}

export function formatVersions(v: AppVersions): string {
  return `Next ${v.next}, React ${v.react}, react-dom ${v.reactDom}`;
}
