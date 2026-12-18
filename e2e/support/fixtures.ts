/**
 * Fixture dùng chung cho E2E (T20).
 *
 * Mỗi test có context riêng cho Admin và cho Customer (cookie jar riêng). Context tạo lười: test chỉ
 * dùng Admin thì không mở Customer. `api` gọi thẳng server từ Node, không chịu `context.setOffline`.
 */
import { rm } from 'node:fs/promises';

import {
  test as base,
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
  type TestInfo,
} from '@playwright/test';

import { ADMIN_URL, CUSTOMER_URL, SERVER_URL } from './ports.ts';

/**
 * Context có quay video, giữ video khi test fail (như `video: 'retain-on-failure'`). Tuỳ chọn `video`
 * của config chỉ áp cho fixture `context` mặc định; test E2E cần 2 app nên tự tạo context. Trace và
 * screenshot khi fail thì Playwright vẫn tự ghi cho mọi context của test.
 */
export async function recordedContext(
  browser: Browser,
  testInfo: TestInfo,
  name: string,
  baseURL: string,
  options: Omit<BrowserContextOptions, 'baseURL' | 'recordVideo'> = {},
): Promise<{ context: BrowserContext; finish: () => Promise<void> }> {
  const dir = testInfo.outputPath(`video-${name}`);
  const context = await browser.newContext({ ...options, baseURL, recordVideo: { dir } });
  return {
    context,
    finish: async () => {
      const videos = context.pages().map((page) => page.video());
      await context.close();
      if (testInfo.status === testInfo.expectedStatus) {
        await rm(dir, { recursive: true, force: true });
        return;
      }
      for (const [i, video] of videos.entries()) {
        if (video) {
          await testInfo.attach(`video-${name}-${String(i + 1)}`, {
            path: await video.path(),
            contentType: 'video/webm',
          });
        }
      }
    },
  };
}

type Fixtures = {
  api: APIRequestContext;
  adminContext: BrowserContext;
  adminPage: Page;
  customerContext: BrowserContext;
  customerPage: Page;
};

export const test = base.extend<Fixtures>({
  api: async ({ playwright }, use) => {
    const api = await playwright.request.newContext({ baseURL: SERVER_URL });
    await use(api);
    await api.dispose();
  },
  adminContext: async ({ browser }, use, testInfo) => {
    const { context, finish } = await recordedContext(browser, testInfo, 'admin', ADMIN_URL);
    await use(context);
    await finish();
  },
  adminPage: async ({ adminContext }, use) => {
    await use(await adminContext.newPage());
  },
  customerContext: async ({ browser }, use, testInfo) => {
    const { context, finish } = await recordedContext(browser, testInfo, 'customer', CUSTOMER_URL);
    await use(context);
    await finish();
  },
  customerPage: async ({ customerContext }, use) => {
    await use(await customerContext.newPage());
  },
});

export { expect };
