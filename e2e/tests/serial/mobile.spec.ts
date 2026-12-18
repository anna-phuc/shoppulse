/**
 * C11 (T20): Customer ở 360 px. Phần của tiêu chí C6 không cần Lighthouse: không cuộn ngang ở danh sách
 * đơn và ở chat, BottomNavigation hiện, Fab không che Snackbar.
 *
 * Mở widget chat là `chat:read` trên hội thoại chung của khách demo, nên file nằm trong project `serial`.
 */
import type { Page } from '@playwright/test';

import { customerConnection, customerOrderCard, loginCustomer } from '../../support/app.ts';
import { closeCustomerChat, customerFab, openCustomerChat } from '../../support/chat.ts';
import { expect, recordedContext, test } from '../../support/fixtures.ts';
import { CUSTOMER_URL } from '../../support/ports.ts';
import { adminToken, createOrder, setStatus } from '../../support/server.ts';

const WIDTH = 360;

const horizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('C11: Customer 360 px: không cuộn ngang, có BottomNavigation, Fab không che Snackbar', async ({
  api,
  browser,
}, testInfo) => {
  const order = await createOrder(api);
  const mobile = await recordedContext(browser, testInfo, 'mobile', CUSTOMER_URL, {
    viewport: { width: WIDTH, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await mobile.context.newPage();
    await loginCustomer(page, '/orders');
    await expect(customerOrderCard(page, order.code)).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);

    const bottomNav = page.getByRole('navigation', { name: 'Điều hướng chính' });
    await expect(bottomNav).toBeVisible();
    const navBox = await bottomNav.boundingBox();
    expect(navBox && navBox.y + navBox.height).toBeCloseTo(740, 0);

    const token = await adminToken(api);
    await setStatus(api, token, order, 'confirmed');
    const snackbar = page
      .getByRole('status')
      .filter({ hasText: `Đơn #${order.code} đã chuyển sang Đã xác nhận` });
    await expect(snackbar).toBeVisible();
    const [fabBox, snackBox] = await Promise.all([
      customerFab(page).boundingBox(),
      snackbar.boundingBox(),
    ]);
    expect(fabBox).not.toBeNull();
    expect(snackBox).not.toBeNull();
    if (fabBox && snackBox) {
      const overlapX =
        fabBox.x < snackBox.x + snackBox.width && snackBox.x < fabBox.x + fabBox.width;
      const overlapY =
        fabBox.y < snackBox.y + snackBox.height && snackBox.y < fabBox.y + fabBox.height;
      expect(overlapX && overlapY, 'Fab chat không được đè lên Snackbar').toBe(false);
    }
    expect(await horizontalOverflow(page)).toBe(0);

    await openCustomerChat(page);
    expect(await horizontalOverflow(page)).toBe(0);
    await closeCustomerChat(page);
    await expect(customerConnection(page)).toBeVisible();
  } finally {
    await mobile.finish();
  }
});
