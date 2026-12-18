/**
 * Case QC về đơn hàng (T20, nhóm đã duyệt): C1, C2, C2b, C3, C4.
 *
 * Mỗi test tự tạo đơn và chỉ khẳng định theo mã đơn của chính nó, nên chạy song song được với các file
 * khác trong project `parallel`.
 */
import type { WebSocketRoute } from '@playwright/test';

import {
  adminLive,
  adminOrderRow,
  customerConnection,
  customerOrderCard,
  loginAdmin,
  loginCustomer,
  now,
} from '../support/app.ts';
import { expect, recordedContext, test } from '../support/fixtures.ts';
import { ADMIN_URL } from '../support/ports.ts';
import { adminToken, createOrder, otherCustomerEmail, setStatus } from '../support/server.ts';
import { nextRealtimeSocket } from '../support/socket.ts';

/**
 * Ngưỡng của kịch bản (SPEC A1: đơn mới hiện ≤ 1 giây trên Overview và Orders), không phải thời gian
 * chờ cho ổn định: quá ngưỡng là test đỏ. Tính từ lúc test gửi request tạo đơn.
 */
const NEW_ORDER_THRESHOLD_MS = 1_000;

test('C1: đơn mới hiện trên Overview và Orders trong ≤ 1 giây khi đang online', async ({
  api,
  adminContext,
  adminPage,
}, testInfo) => {
  await loginAdmin(adminPage, '/admin');
  const ordersPage = await adminContext.newPage();
  await ordersPage.goto('/admin/orders');
  await expect(adminLive(ordersPage)).toBeVisible();
  await expect(ordersPage.getByRole('row').nth(1)).toBeVisible();
  const feed = adminPage.getByRole('list', { name: 'Đơn mới nhất' });
  await expect(feed.getByRole('listitem').first()).toBeVisible();

  const started = now();
  const order = await createOrder(api);
  const feedItem = feed.getByRole('listitem').filter({ hasText: order.code });
  const row = adminOrderRow(ordersPage, order.code);
  await Promise.all([
    expect(feedItem).toBeVisible({ timeout: NEW_ORDER_THRESHOLD_MS }),
    expect(row).toBeVisible({ timeout: NEW_ORDER_THRESHOLD_MS }),
  ]);
  testInfo.annotations.push({
    type: 'new-order-ms',
    description: (now() - started).toFixed(0),
  });
});

test('C2: khách demo không nhận cập nhật đơn của khách khác (sentinel là đơn của chính mình)', async ({
  api,
  customerPage,
}) => {
  const otherEmail = await otherCustomerEmail(api);
  const otherOrder = await createOrder(api, otherEmail);
  const ownOrder = await createOrder(api);

  const socket = nextRealtimeSocket(customerPage);
  await loginCustomer(customerPage, '/orders');
  const observed = await socket;
  await expect(customerOrderCard(customerPage, ownOrder.code)).toBeVisible();

  const token = await adminToken(api);
  await setStatus(api, token, otherOrder, 'confirmed');
  // Sentinel: cập nhật đơn của khách demo xảy ra SAU (seq lớn hơn); khi nó tới thì nếu server phát nhầm
  // đơn kia cho khách demo, bản đó cũng đã tới.
  await setStatus(api, token, ownOrder, 'confirmed');

  const ownSnackbar = customerPage
    .getByRole('status')
    .filter({ hasText: `Đơn #${ownOrder.code} đã chuyển sang Đã xác nhận` });
  await expect(ownSnackbar).toBeVisible();
  await expect(customerPage.getByRole('status').filter({ hasText: otherOrder.code })).toHaveCount(
    0,
  );
  await expect(customerOrderCard(customerPage, otherOrder.code)).toHaveCount(0);
  // Lớp dưới UI: socket của khách không nhận frame nào nhắc tới đơn kia (room `customer:<id>`, D-008).
  expect(observed.received.some((frame) => frame.includes(ownOrder.id))).toBe(true);
  expect(observed.received.filter((frame) => frame.includes(otherOrder.id))).toEqual([]);
});

test('C2b: Stepper trang chi tiết đơn đổi bước hiện tại theo order:updated', async ({
  api,
  customerPage,
}) => {
  const token = await adminToken(api);
  const created = await createOrder(api);
  const confirmed = await setStatus(api, token, created, 'confirmed');

  await loginCustomer(customerPage, `/orders/${created.id}`);
  // `data-step` có sẵn trong OrderStepper; MUI Step không có role/aria-current cho bước hiện tại, nên
  // đọc class `Mui-active` của MUI (API class công khai), như `OrderDetailScreen.test`.
  const activeStep = (status: string) =>
    customerPage.locator(`[data-step="${status}"] .Mui-active`).first();
  await expect(activeStep('confirmed')).toBeVisible();
  await expect(
    customerPage.getByRole('main').getByText('Đã xác nhận', { exact: true }),
  ).toBeVisible();

  await setStatus(api, token, confirmed, 'packing');

  await expect(activeStep('packing')).toBeVisible();
  await expect(activeStep('confirmed')).toHaveCount(0);
  await expect(
    customerPage.getByRole('main').getByText('Đang đóng gói', { exact: true }),
  ).toBeVisible();
  await expect(customerConnection(customerPage)).toBeVisible();
});

test('C3: hai tab Admin cùng đổi một đơn → tab cũ nhận CONFLICT, hoàn tác và hiện trạng thái server', async ({
  api,
  adminContext,
  adminPage,
}) => {
  const order = await createOrder(api);
  const path = `/admin/orders?order=${order.id}`;

  await loginAdmin(adminPage, path);
  const drawerA = adminPage.getByRole('dialog');
  await expect(drawerA.getByText(order.code)).toBeVisible();

  // Tab B phải còn giữ `version` cũ lúc bấm. Không chặn thì B nhận `order:updated` của tab A và tự cập
  // nhật trước khi kịp bấm: CONFLICT không xảy ra. `setOffline` cũng không dùng được (offline thì lệnh
  // đi REST và lỗi mạng, không phải CONFLICT). Nên B chuyển tiếp mọi frame, chỉ bỏ `order:updated` của
  // đúng đơn này.
  const tabB = await adminContext.newPage();
  await tabB.routeWebSocket(/\/socket\.io\//, (ws: WebSocketRoute) => {
    const server = ws.connectToServer();
    server.onMessage((message) => {
      if (
        typeof message === 'string' &&
        message.includes('"order:updated"') &&
        message.includes(order.id)
      ) {
        return;
      }
      ws.send(message);
    });
  });
  await tabB.goto(path);
  await expect(adminLive(tabB)).toBeVisible();
  const drawerB = tabB.getByRole('dialog');
  await expect(drawerB.getByText(order.code)).toBeVisible();
  await expect(drawerB.getByRole('button', { name: 'Xác nhận', exact: true })).toBeEnabled();

  await drawerA.getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await expect(adminPage.getByText(`Đơn ${order.code}: Đã xác nhận`)).toBeVisible();

  await drawerB.getByRole('button', { name: 'Huỷ', exact: true }).click();
  await tabB.getByRole('button', { name: 'Huỷ đơn', exact: true }).click();

  await expect(
    tabB.getByText(
      `Đơn ${order.code} vừa được cập nhật bởi người khác. Đã tải trạng thái mới nhất.`,
    ),
  ).toBeVisible();
  // Hoàn tác optimistic "Đã huỷ" và ghi bản server (`details.current`): B thấy "Đã xác nhận" và các nút
  // của trạng thái mới, như tab A.
  await expect(drawerB.getByText('Đã xác nhận', { exact: true }).first()).toBeVisible();
  await expect(drawerB.getByText('Đã huỷ', { exact: true })).toHaveCount(0);
  await expect(drawerB.getByRole('button', { name: 'Đóng gói', exact: true })).toBeEnabled();
  await expect(adminOrderRow(tabB, order.code)).toContainText('Đã xác nhận');

  const token = await adminToken(api);
  const res = await api.get(`/orders/${order.id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(((await res.json()) as { status: string }).status).toBe('confirmed');
});

test('C4: bộ lọc Orders giữ sau F5 và khi mở link ở phiên khác', async ({
  api,
  browser,
  adminPage,
}, testInfo) => {
  const order = await createOrder(api);
  await loginAdmin(adminPage, '/admin/orders');

  const statusFilter = adminPage.getByRole('combobox', { name: 'Lọc theo trạng thái' });
  await statusFilter.click();
  await adminPage.getByTitle('Chờ xác nhận', { exact: true }).click();
  await adminPage.keyboard.press('Escape');
  const search = adminPage.getByRole('searchbox', { name: 'Tìm mã đơn hoặc tên khách' });
  await search.fill(order.code);
  await search.press('Enter');

  await expect(adminPage).toHaveURL(
    (url) =>
      url.searchParams.get('status') === 'pending' && url.searchParams.get('q') === order.code,
  );

  // AntD Select không có vùng chứa giá trị có role; lấy khung `.ant-select` bọc combobox (như
  // `OrdersPage.test`).
  const expectFiltered = async (page: typeof adminPage) => {
    const combobox = page.getByRole('combobox', { name: 'Lọc theo trạng thái' });
    await expect(page.locator('.ant-select').filter({ has: combobox })).toContainText(
      'Chờ xác nhận',
    );
    await expect(page.getByRole('searchbox', { name: 'Tìm mã đơn hoặc tên khách' })).toHaveValue(
      order.code,
    );
    await expect(adminOrderRow(page, order.code)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Xoá lọc' })).toBeEnabled();
  };
  await expectFiltered(adminPage);

  // F5: phiên sống lại qua cookie refresh thật, bộ lọc đọc lại từ URL.
  await adminPage.reload();
  await expect(adminLive(adminPage)).toBeVisible();
  await expectFiltered(adminPage);

  // Link sang một phiên khác (context mới, đăng nhập riêng): `?next=` đưa về đúng URL có bộ lọc.
  const url = new URL(adminPage.url());
  const other = await recordedContext(browser, testInfo, 'admin-link', ADMIN_URL);
  try {
    const page = await other.context.newPage();
    await loginAdmin(page, `${url.pathname}${url.search}`);
    await expectFiltered(page);
  } finally {
    await other.finish();
  }
});
