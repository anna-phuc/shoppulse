/**
 * Build bản production cho E2E (T20, D-122): server (tsup) và hai app Next với URL API của môi trường
 * E2E. Biến `NEXT_PUBLIC_*` được Next nhúng lúc build, nên phải build riêng; bản này ghi đè `.next` của
 * lần `pnpm build` thường. Chạy xong E2E, muốn `next start` bản thường thì `pnpm build` lại.
 *
 * Chạy bằng `node support/build-apps.ts` (Node 26 tự bỏ type khi chạy file `.ts`).
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { SERVER_URL } from './ports.ts';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

function build(pkg: string, env: Record<string, string> = {}): void {
  console.log(`\n[e2e] build ${pkg}`);
  execFileSync('pnpm', ['-F', pkg, 'build'], {
    cwd: repoRoot,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
}

const apiEnv = { NEXT_PUBLIC_API_URL: SERVER_URL, NEXT_PUBLIC_WS_URL: SERVER_URL };

build('@shoppulse/server');
// Như bản deploy T22A (D-058): bật công cụ demo để có nút "Giả lập mất mạng 10 giây".
build('@shoppulse/admin', { ...apiEnv, NEXT_PUBLIC_DEMO_TOOLS: 'true' });
build('@shoppulse/customer', apiEnv);
