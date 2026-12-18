/**
 * Build bản đo (D-124). `--profile`: Admin build bằng `next build --profile` (React production
 * profiling, Profiler mới đo được) cho `render-burst`. Không cờ: bản giống deploy cho Lighthouse và
 * bundle.
 *
 * Cả hai trỏ API về server đo (`localhost:4400`) và Admin có `NEXT_PUBLIC_DEMO_TOOLS=true` như bản
 * deploy (D-058). Bản này **ghi đè `.next`** của build thường và E2E: đo xong chạy `pnpm build` lại.
 *
 *   node src/build.ts [--profile]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { REPO_ROOT, RESULTS_DIR, SERVER_URL } from './lib/env.ts';
import { BUILD_MARKER, gitState, type BuildMarker } from './lib/machine.ts';

const { values } = parseArgs({ options: { profile: { type: 'boolean', default: false } } });
const profile = values.profile;

function pnpm(args: string[], env: Record<string, string> = {}): void {
  console.log(`\n[perf] pnpm ${args.join(' ')}`);
  execFileSync('pnpm', args, { cwd: REPO_ROOT, stdio: 'inherit', env: { ...process.env, ...env } });
}

const apiEnv = { NEXT_PUBLIC_API_URL: SERVER_URL, NEXT_PUBLIC_WS_URL: SERVER_URL };

pnpm(['-F', '@shoppulse/server', 'build']);
// `exec next build` thay vì `build --profile`: cờ đi thẳng tới Next, không qua pnpm.
pnpm(['-F', '@shoppulse/admin', 'exec', 'next', 'build', ...(profile ? ['--profile'] : [])], {
  ...apiEnv,
  NEXT_PUBLIC_DEMO_TOOLS: 'true',
});
pnpm(['-F', '@shoppulse/customer', 'exec', 'next', 'build'], apiEnv);

const git = gitState();
const marker: BuildMarker = {
  profile,
  builtAt: new Date().toISOString(),
  gitHead: git.head,
  gitDirty: git.dirty,
  demoTools: true,
};
mkdirSync(RESULTS_DIR, { recursive: true });
writeFileSync(BUILD_MARKER, `${JSON.stringify(marker, null, 2)}\n`);
console.log(
  `\n[perf] Xong (${profile ? 'có --profile' : 'giống deploy'}). Đo xong nhớ chạy "pnpm build" lại: bản này ghi đè .next.`,
);
