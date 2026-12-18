/**
 * Luồng 3 – Mất mạng (T20): Admin ở Orders trang 1; `context.setOffline(true)`; server tạo 3 đơn;
 * `setOffline(false)` → badge về "Live", 3 đơn xuất hiện, không trùng.
 *
 * `setOffline` của Playwright KHÔNG đóng WebSocket đang mở (docs `BrowserContext.setOffline`: Chromium
 * chỉ chặn kết nối mới và có thể giữ message tới khi online lại). App không dựa vào điều đó: realtime-client
 * nghe sự kiện `offline` của `window`, tự đóng socket, và khi `online` thì nối lại + `sync:since` (D-052).
 * Vì Chromium có thể giao bù message, "3 đơn hiện ra" một mình không chứng minh gì; test khẳng định cả
 * đường đi: socket cũ đóng, có socket mới, socket mới gửi `sync:since`. Chromium chỉ báo `close` của
 * socket cũ sau khi online lại, nên bước đó kiểm sau `setOffline(false)`.
 */
import { adminLive, adminOrderRow, loginAdmin, waitForOrdersTable } from '../support/app.ts';
import { expect, test } from '../support/fixtures.ts';
import { createOrder, createOrders } from '../support/server.ts';
import { expectClosed, expectEmitted, nextRealtimeSocket } from '../support/socket.ts';

test('Luồng 3: mất mạng khi đang ở Orders trang 1 → nối lại, 3 đơn tạo lúc offline hiện đủ, không trùng', async ({
  api,
  adminContext,
  adminPage,
}) => {
  const firstSocket = nextRealtimeSocket(adminPage);
  await loginAdmin(adminPage, '/admin/orders');
  const before = await firstSocket;
  await waitForOrdersTable(adminPage);

  await adminContext.setOffline(true);
  // App nhận `offline` của window và tự đóng socket (D-052): badge đỏ ngay, không chờ ping timeout.
  await expect(adminPage.getByText('Mất kết nối', { exact: true })).toBeVisible();

  // `api` chạy ở Node, không bị setOffline. 201 = 3 đơn đã commit và đã vào event log.
  const offlineOrders = await createOrders(api, undefined, 3);

  const nextSocket = nextRealtimeSocket(adminPage);
  await adminContext.setOffline(false);
  const after = await nextSocket;
  await expect(adminLive(adminPage)).toBeVisible();
  // Đường đi: socket cũ đã đóng (không phải Chromium giữ message rồi giao bù), socket mới xin bù sự kiện.
  await expectClosed(before);
  expect(after.ws).not.toBe(before.ws);
  await expectEmitted(after, 'sync:since');

  for (const order of offlineOrders) {
    await expect(adminOrderRow(adminPage, order.code)).toBeVisible();
  }

  // Sentinel: `toHaveCount(1)` dừng ngay khi đủ 1, nên một bản trùng tới muộn vẫn lọt. Sự kiện tới theo
  // thứ tự `seq`: khi đơn tạo sau lúc online đã hiện thì mọi bản trùng (nếu có) cũng đã được xử lý.
  const sentinel = await createOrder(api);
  await expect(adminOrderRow(adminPage, sentinel.code)).toBeVisible();
  for (const order of offlineOrders) {
    await expect(adminOrderRow(adminPage, order.code)).toHaveCount(1);
  }
  // Trang 1, không lọc: đơn mới chèn vào bảng, không có banner.
  await expect(adminPage.getByText(/^Có \d+ đơn mới$/)).toHaveCount(0);
});

test('C6: nút "Giả lập mất mạng 10 giây" → vàng → tự nối lại, đơn tạo lúc đó được bù qua sync:since', async ({
  api,
  adminPage,
}) => {
  await loginAdmin(adminPage, '/admin/settings');
  const button = adminPage.getByRole('button', { name: 'Giả lập mất mạng 10 giây' });
  await expect(button).toBeEnabled();

  const nextSocket = nextRealtimeSocket(adminPage);
  await button.click();
  await expect(adminPage.getByText('Đang kết nối lại…', { exact: true })).toBeVisible();
  await expect(
    adminPage.getByRole('button', { name: /^Đang mất mạng… còn \d+ giây$/ }),
  ).toBeVisible();

  const offlineOrders = await createOrders(api, undefined, 2);

  // 10 giây là phần cố định của kịch bản (nút giả lập 10 giây). Chờ điều kiện "Live" với timeout 20 giây
  // = 10 giây + kết nối lại; không chờ theo đồng hồ.
  await expect(adminLive(adminPage)).toBeVisible({ timeout: 20_000 });
  const after = await nextSocket;
  await expectEmitted(after, 'sync:since');
  for (const order of offlineOrders) {
    await expect
      .poll(() => after.received.some((frame) => frame.includes(order.id)), {
        message: `sync:since phải bù đơn ${order.code}`,
      })
      .toBe(true);
  }

  // Trên giao diện: tìm theo mã thay vì đọc trang 1, vì các test chạy song song cũng tạo đơn và có thể
  // đẩy 2 đơn này ra khỏi 20 dòng đầu trong 10 giây chờ.
  await adminPage.getByRole('link', { name: 'Đơn hàng' }).click();
  const search = adminPage.getByRole('searchbox', { name: 'Tìm mã đơn hoặc tên khách' });
  for (const order of offlineOrders) {
    await search.fill(order.code);
    await search.press('Enter');
    await expect(adminOrderRow(adminPage, order.code)).toHaveCount(1);
  }
});
