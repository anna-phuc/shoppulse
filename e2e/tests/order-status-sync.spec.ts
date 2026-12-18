/**
 * Luồng 1 – Đồng bộ trạng thái (T20): Admin xác nhận một đơn `pending` của khách demo → Portal của khách
 * đổi Chip sang "Đã xác nhận" và hiện Snackbar, trong ngưỡng 2 giây.
 *
 * Đơn do chính test tạo (endpoint E2E), không dùng đơn seed: chạy lại hay chạy song song vẫn độc lập.
 */
import { adminLive, customerOrderCard, loginAdmin, loginCustomer, now } from '../support/app.ts';
import { expect, test } from '../support/fixtures.ts';
import { createOrder } from '../support/server.ts';

/**
 * Ngưỡng của kịch bản (T20: "≤ 2 giây"; SPEC ghi ≤ 1 giây, T20 nới cho máy CI), không phải thời gian
 * chờ cho ổn định: quá ngưỡng là test đỏ.
 */
const SYNC_THRESHOLD_MS = 2_000;

test('Luồng 1: Admin xác nhận đơn pending → Portal khách đổi Chip + Snackbar trong ≤ 2 giây', async ({
  api,
  adminPage,
  customerPage,
}, testInfo) => {
  const order = await createOrder(api);

  await loginCustomer(customerPage, '/orders');
  const card = customerOrderCard(customerPage, order.code);
  await expect(card.getByText('Chờ xác nhận', { exact: true })).toBeVisible();

  await loginAdmin(adminPage, `/admin/orders?order=${order.id}`);
  const drawer = adminPage.getByRole('dialog');
  await expect(drawer.getByText(order.code)).toBeVisible();
  await expect(adminLive(adminPage)).toBeVisible();

  const confirm = drawer.getByRole('button', { name: 'Xác nhận', exact: true });
  const started = now();
  await confirm.click();

  await expect(card.getByText('Đã xác nhận', { exact: true })).toBeVisible({
    timeout: SYNC_THRESHOLD_MS,
  });
  const chipMs = now() - started;
  await expect(
    customerPage
      .getByRole('status')
      .filter({ hasText: `Đơn #${order.code} đã chuyển sang Đã xác nhận` }),
  ).toBeVisible({ timeout: Math.max(1, SYNC_THRESHOLD_MS - chipMs) });
  const snackbarMs = now() - started;
  testInfo.annotations.push(
    { type: 'chip-ms', description: chipMs.toFixed(0) },
    { type: 'snackbar-ms', description: snackbarMs.toFixed(0) },
  );

  // Phía Admin: Tag trong Drawer giữ trạng thái mới sau khi server xác nhận.
  await expect(drawer.getByText('Đã xác nhận', { exact: true }).first()).toBeVisible();
});
