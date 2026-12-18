/**
 * Phiên đăng nhập trong trình duyệt thật (T20): C10, C10b.
 *
 * Fixture mặc định cho mỗi app một context riêng, nên lỗi cookie dùng chung giữa hai app (D-043, D-049:
 * cookie `localhost` không tách theo cổng) không lộ ra ở các luồng khác. Ở đây cố ý dùng chung context.
 */
import type { Page } from '@playwright/test';

import { adminLive, customerConnection, loginAdmin, loginCustomer } from '../support/app.ts';
import { expect, recordedContext, test } from '../support/fixtures.ts';
import { ADMIN_URL, CUSTOMER_URL } from '../support/ports.ts';

test('C10: Admin và Customer cùng một trình duyệt: F5 cả hai vẫn đăng nhập, đăng xuất Customer không đụng Admin', async ({
  browser,
}, testInfo) => {
  const shared = await recordedContext(browser, testInfo, 'shared', ADMIN_URL);
  try {
    const admin = await shared.context.newPage();
    const customer = await shared.context.newPage();
    await loginAdmin(admin, '/admin');
    await loginCustomer(customer, '/orders', CUSTOMER_URL);

    await Promise.all([admin.reload(), customer.reload()]);
    await expect(adminLive(admin)).toBeVisible();
    await expect(customerConnection(customer)).toBeVisible();
    await expect(admin).toHaveURL(`${ADMIN_URL}/admin`);
    await expect(customer).toHaveURL(`${CUSTOMER_URL}/orders`);

    await customer.goto(`${CUSTOMER_URL}/account`);
    await customer.getByRole('button', { name: 'Đăng xuất' }).click();
    await expect(customer).toHaveURL(/\/login(\?|$)/);

    await admin.reload();
    await expect(adminLive(admin)).toBeVisible();
    await expect(admin).toHaveURL(`${ADMIN_URL}/admin`);
  } finally {
    await shared.finish();
  }
});

test('C10b: hai tab Admin F5 cùng lúc: refresh lần lượt qua Web Locks thật, không tab nào bị đăng xuất', async ({
  adminContext,
  adminPage,
}) => {
  await loginAdmin(adminPage, '/admin/orders');
  const second = await adminContext.newPage();
  await second.goto('/admin');
  await expect(adminLive(second)).toBeVisible();

  const refreshes = new Map<Page, number[]>();
  for (const page of [adminPage, second]) {
    const statuses: number[] = [];
    refreshes.set(page, statuses);
    page.on('response', (response) => {
      if (new URL(response.url()).pathname === '/auth/refresh') statuses.push(response.status());
    });
  }

  // Hai tab cùng gửi refresh bằng một cookie là "dùng lại token" với server (D-009) → thu hồi cả family
  // → cả hai bị đăng xuất. Web Locks (D-110) xếp hai lần refresh nối tiếp, tab sau đọc cookie mới.
  await Promise.all([adminPage.reload(), second.reload()]);
  await expect(adminLive(adminPage)).toBeVisible();
  await expect(adminLive(second)).toBeVisible();
  await expect(adminPage).toHaveURL(/\/admin\/orders$/);
  await expect(second).toHaveURL(/\/admin$/);
  expect(refreshes.get(adminPage)).toEqual([200]);
  expect(refreshes.get(second)).toEqual([200]);
});
