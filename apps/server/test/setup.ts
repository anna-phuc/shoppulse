/**
 * Tiện ích test dùng chung: DB SQLite riêng cho từng file test (chép từ DB mẫu),
 * env hợp lệ và app đã cấu hình. Mỗi file test độc lập nên chạy song song được.
 */
import { randomUUID } from 'node:crypto';
import { copyFileSync } from 'node:fs';
import path from 'node:path';

import { authUserSchema } from '@shoppulse/shared-types';
import { vi } from 'vitest';

import { createApp, type AppDeps } from '../src/app.js';
import type { Env } from '../src/config/env.js';
import { createPrismaClient, type PrismaClient } from '../src/db/client.js';
import { deleteSqliteFiles } from '../src/db/reset-guard.js';
import type { Logger } from '../src/lib/logger.js';
import { signAccessToken } from '../src/modules/auth/tokens.js';
import type { Publisher } from '../src/realtime/publisher.js';
import { TEMPLATE_DB, TEST_TMP_DIR } from './paths.js';

export const TEST_JWT_SECRET = 'test-secret-chi-dung-cho-vitest-0123456789abcdef';
export const ALLOWED_ORIGIN = 'http://localhost:3001';

export type TestDb = {
  path: string;
  url: string;
  prisma: PrismaClient;
  cleanup: () => Promise<void>;
};

/** Bản sao riêng của DB mẫu (đã có schema + dữ liệu seed). */
export function createTestDb(name = 'db'): TestDb {
  const dbPath = path.join(TEST_TMP_DIR, `${name}-${randomUUID()}.db`);
  copyFileSync(TEMPLATE_DB, dbPath);
  const url = `file:${dbPath}`;
  const prisma = createPrismaClient(url);
  return {
    path: dbPath,
    url,
    prisma,
    cleanup: async () => {
      await prisma.$disconnect();
      deleteSqliteFiles(dbPath);
    },
  };
}

export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    NODE_ENV: 'test',
    PORT: 4000,
    DATABASE_URL: 'file:./test/.tmp/unused.db',
    JWT_SECRET: TEST_JWT_SECRET,
    ALLOWED_ORIGINS: ['http://localhost:3000', ALLOWED_ORIGIN],
    SIMULATOR_MODE: 'paused',
    TRUST_PROXY_HOPS: 1,
    ...overrides,
  };
}

export function silentLogger() {
  return { info: vi.fn<Logger['info']>(), error: vi.fn<Logger['error']>() } satisfies Logger;
}

/** App cho test: rate limit đăng nhập nới rộng, trừ khi test truyền giá trị riêng. */
export function createTestApp(
  prisma: PrismaClient,
  overrides: Partial<Omit<AppDeps, 'prisma'>> = {},
) {
  return createTestAppParts(prisma, overrides).app;
}

/** Như createTestApp nhưng trả đủ app, services, event log và hàm gắn Socket.IO. */
export function createTestAppParts(
  prisma: PrismaClient,
  overrides: Partial<Omit<AppDeps, 'prisma'>> = {},
) {
  return createApp({
    prisma,
    env: testEnv(),
    logger: silentLogger(),
    loginRateLimit: { limit: 1000, windowMs: 60_000 },
    ...overrides,
  });
}

// ---------- Token và publisher cho test REST (T04) ----------

/** Access token của user có trong DB (ký trực tiếp, không qua /auth/login nên không đụng rate limit). */
export async function tokenFor(prisma: PrismaClient, email: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  return signAccessToken(
    authUserSchema.parse({
      id: user.id,
      email: user.email,
      role: user.role,
      customerId: user.customerId,
    }),
    { secret: TEST_JWT_SECRET },
  );
}

/** Token của một khách bất kỳ (khách seed không có tài khoản, chỉ khách demo có). */
export function tokenForCustomer(customerId: string): Promise<string> {
  return signAccessToken(
    {
      id: `test-user-${customerId}`,
      email: 'khach-test@example.com',
      role: 'customer',
      customerId,
    },
    { secret: TEST_JWT_SECRET },
  );
}

export type PublishedEvent = { event: string; rooms: string[]; payload: unknown };

/** Publisher ghi lại mọi sự kiện để test kiểm tra service đã phát gì, tới room nào. */
export function recordingPublisher() {
  const events: PublishedEvent[] = [];
  const publisher: Publisher = {
    publish: (event, rooms, payload) => {
      events.push({ event, rooms: [...rooms], payload });
    },
  };
  return { publisher, events };
}
