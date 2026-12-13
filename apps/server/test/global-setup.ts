import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

import { createPrismaClient } from '../src/db/client.js';
import { seed } from '../prisma/seed.js';
import { SERVER_ROOT, TEMPLATE_DB, TEMPLATE_SEED_NOW, TEST_TMP_DIR } from './paths.js';

/** Chạy một lần trước toàn bộ test: tạo DB mẫu bằng migration thật rồi seed. */
export default async function setup(): Promise<() => void> {
  rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  mkdirSync(TEST_TMP_DIR, { recursive: true });

  const prismaCli = path.join(SERVER_ROOT, 'node_modules', 'prisma', 'build', 'index.js');
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: SERVER_ROOT,
    env: { ...process.env, DATABASE_URL: `file:${TEMPLATE_DB}`, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    stdio: 'pipe',
  });

  const prisma = createPrismaClient(`file:${TEMPLATE_DB}`);
  try {
    await seed(prisma, { now: TEMPLATE_SEED_NOW });
  } finally {
    await prisma.$disconnect();
  }

  return () => {
    rmSync(TEST_TMP_DIR, { recursive: true, force: true });
  };
}
