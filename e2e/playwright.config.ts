/**
 * Playwright cho ShopPulse (T20, D-122).
 *
 * - 3 tiến trình chạy bản production build (`pnpm run build:apps` trước): server `node dist/index.js`,
 *   Admin và Customer `next start`. Cổng riêng cho E2E, xem `support/ports.ts`.
 * - Server: DB SQLite riêng (`apps/server/e2e.db`, `db:reset` mỗi lượt chạy), `NODE_ENV=test` nên
 *   simulator luôn `paused`, `E2E=true` để có `POST /__e2e/orders` và giới hạn đăng nhập nới rộng.
 * - `JWT_SECRET` sinh ngẫu nhiên mỗi lượt chạy, không ghi ra file hay log.
 */
import { randomBytes } from 'node:crypto';
import path from 'node:path';

import { defineConfig, devices } from '@playwright/test';

import { ADMIN_URL, CUSTOMER_URL, E2E_PORTS, SERVER_URL } from './support/ports.ts';

// Config được nạp lại trong mỗi worker; gán vào env của tiến trình chính để mọi nơi cùng một giá trị.
process.env.E2E_JWT_SECRET ??= randomBytes(48).toString('base64');

const isCI = !!process.env.CI;
const repoRoot = path.resolve(import.meta.dirname, '..');

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  timeout: 60_000,
  // Test không phụ thuộc nhau về dữ liệu: mỗi test tự tạo đơn bằng endpoint E2E và chỉ khẳng định theo
  // mã đơn của chính nó. Ngoại lệ: các test chat dùng chung hội thoại của khách demo nên `chat.spec.ts`
  // tự khai báo `mode: 'serial'`; C5 đếm banner chính xác nên cũng chạy serial (xem từng file).
  fullyParallel: true,
  forbidOnly: isCI,
  // CI: một test chỉ xanh ở lần retry vẫn làm job đỏ (`failOnFlakyTests`), trace của lần đầu vẫn giữ.
  retries: isCI ? 1 : 0,
  failOnFlakyTests: isCI,
  // CI: 1 worker theo khuyến nghị của Playwright cho runner nhỏ (2 vCPU chạy 3 tiến trình Node +
  // Chromium); ngưỡng thời gian của Luồng 1 và C1 là phép đo, chạy tuần tự để bớt nhiễu do tải. Local
  // chạy song song để chứng minh test độc lập.
  workers: isCI ? 1 : 3,
  reporter: isCI
    ? [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }], ['github']]
    : [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium' }],
  webServer: [
    {
      name: 'server',
      cwd: path.join(repoRoot, 'apps/server'),
      // Gọi thẳng `node`, không qua `pnpm start` (có `--env-file-if-exists=.env`): env của E2E đặt đủ
      // mọi biến, không để `.env` của máy dev chen vào.
      command: 'pnpm run db:reset && node dist/index.js',
      url: `${SERVER_URL}/health`,
      env: {
        NODE_ENV: 'test',
        PORT: String(E2E_PORTS.server),
        DATABASE_URL: 'file:./e2e.db',
        JWT_SECRET: process.env.E2E_JWT_SECRET,
        ALLOWED_ORIGINS: `${ADMIN_URL},${CUSTOMER_URL}`,
        SIMULATOR_MODE: 'paused',
        E2E: 'true',
      },
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      name: 'admin',
      cwd: path.join(repoRoot, 'apps/admin'),
      // Gọi thẳng binary của Next (không qua `pnpm exec`) để SIGTERM lúc tắt không bị báo là lỗi.
      command: `./node_modules/.bin/next start --port ${String(E2E_PORTS.admin)}`,
      url: `${ADMIN_URL}/admin/login`,
      reuseExistingServer: false,
      timeout: 120_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      name: 'customer',
      cwd: path.join(repoRoot, 'apps/customer'),
      // Gọi thẳng binary của Next (không qua `pnpm exec`) để SIGTERM lúc tắt không bị báo là lỗi.
      command: `./node_modules/.bin/next start --port ${String(E2E_PORTS.customer)}`,
      url: `${CUSTOMER_URL}/login`,
      reuseExistingServer: false,
      timeout: 120_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
  ],
});
