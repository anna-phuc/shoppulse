/**
 * C5 (T20): mất mạng khi đang ở Orders trang 2 → sau khi nối lại, bảng không nhảy, banner đếm đúng
 * "Có 3 đơn mới"; bấm "Xem" về trang 1 thấy đủ 3 đơn.
 *
 * Banner đếm MỌI đơn mới, nên số 3 chỉ đúng khi không test nào khác tạo đơn cùng lúc: file nằm trong
 * project `serial` (chạy sau project `parallel`, `workers: 1`; xem `playwright.config.ts`, D-122).
 */
import { adminLive, adminOrderRow, loginAdmin } from '../../support/app.ts';
import { expect, test } from '../../support/fixtures.ts';
import { createOrders } from '../../support/server.ts';
import { expectClosed, expectEmitted, nextRealtimeSocket } from '../../support/socket.ts';

test('C5: mất mạng ở trang 2 → nối lại: trang không nhảy, banner "Có 3 đơn mới", "Xem" về trang 1', async ({
  api,
  adminContext,
  adminPage,
}) => {
  const firstSocket = nextRealtimeSocket(adminPage);
  await loginAdmin(adminPage, '/admin/orders?page=2');
  const before = await firstSocket;
  const firstRow = adminPage.getByRole('row').nth(1);
  // Chờ dòng dữ liệu thật (có mã đơn), không phải dòng trống lúc bảng đang tải.
  await expect(firstRow).toContainText(/SP\d+/);
  const firstRowText = (await firstRow.textContent()) ?? '';

  await adminContext.setOffline(true);
  await expect(adminPage.getByText('Mất kết nối', { exact: true })).toBeVisible();
  const offlineOrders = await createOrders(api, undefined, 3);

  const nextSocket = nextRealtimeSocket(adminPage);
  await adminContext.setOffline(false);
  const after = await nextSocket;
  await expect(adminLive(adminPage)).toBeVisible();
  await expectClosed(before);
  await expectEmitted(after, 'sync:since');

  await expect(adminPage.getByText('Có 3 đơn mới', { exact: true })).toBeVisible();
  // Trang 2 không chèn đơn mới: dòng đầu giữ nguyên, không đơn nào trong 3 đơn hiện ở đây.
  await expect(adminPage.getByRole('row').nth(1)).toHaveText(firstRowText);
  for (const order of offlineOrders) {
    await expect(adminOrderRow(adminPage, order.code)).toHaveCount(0);
  }

  await adminPage.getByRole('button', { name: 'Xem', exact: true }).click();
  await expect(adminPage).toHaveURL((url) => (url.searchParams.get('page') ?? '1') === '1');
  for (const order of offlineOrders) {
    await expect(adminOrderRow(adminPage, order.code)).toHaveCount(1);
  }
  await expect(adminPage.getByText(/^Có \d+ đơn mới$/)).toHaveCount(0);
});
