/**
 * Chat qua server thật (T20): Luồng 2 và các case QC C7, C8, C9.
 *
 * Seed chỉ có một tài khoản khách nên mọi test ở đây dùng chung hội thoại của khách demo: `chat:read`
 * của test này làm hiện "Đã xem" hay xoá "chưa đọc" mà test khác đang chờ. Vì vậy file nằm trong project
 * `serial` (`workers: 1`, chạy sau project `parallel`, xem `playwright.config.ts` và D-122) và nhóm chạy
 * tuần tự.
 */
import type { WebSocketRoute } from '@playwright/test';

import { customerConnection, loginAdmin, loginCustomer } from '../../support/app.ts';
import {
  adminConversation,
  adminMessage,
  adminSend,
  adminThread,
  closeCustomerChat,
  customerBubble,
  customerChat,
  customerFab,
  customerSend,
  expectAdminSent,
  expectCustomerSent,
  openCustomerChat,
  uniqueText,
} from '../../support/chat.ts';
import { expect, test } from '../../support/fixtures.ts';

test.describe.configure({ mode: 'serial' });

test('Luồng 2: chat 2 chiều, badge chưa đọc, khách nhận tin khi đóng widget, "Đã xem"', async ({
  adminPage,
  customerPage,
}) => {
  const fromCustomer = uniqueText('E2E khách');
  const fromShop = uniqueText('E2E shop');

  await loginAdmin(adminPage, '/admin/inbox');

  // Khách mở widget (đọc hết tin cũ), gửi tin, đóng widget.
  await loginCustomer(customerPage, '/orders');
  await openCustomerChat(customerPage);
  await customerSend(customerPage, fromCustomer);
  await expectCustomerSent(customerPage, fromCustomer);
  await closeCustomerChat(customerPage);

  // Admin chưa mở hội thoại: preview là tin mới của khách và có tin chưa đọc. Số chưa đọc không khẳng
  // định cụ thể (tin cũ của khách từ seed hay lượt chạy trước có thể vẫn chưa đọc).
  const conversation = adminConversation(adminPage, fromCustomer);
  await expect(conversation).toBeVisible();
  await expect(conversation).toContainText(/\d+ tin chưa đọc/);

  await conversation.click();
  await expect(adminMessage(adminPage, fromCustomer)).toBeVisible();
  // Admin mở hội thoại → `chat:read` → hết chưa đọc.
  await expect(adminConversation(adminPage, fromCustomer)).not.toContainText(/tin chưa đọc/);

  await adminSend(adminPage, fromShop);
  await expectAdminSent(adminPage, fromShop);
  // Phủ định có điểm tựa: tin đã được server lưu (ack), còn khách chưa mở widget nên chưa thể có
  // `chat:read`. "Đã xem" lúc này là sai.
  await expect(adminMessage(adminPage, fromShop)).not.toContainText('Đã xem');

  // Widget đóng vẫn nhận tin: Fab báo 1 tin chưa đọc (khách đã đọc hết khi mở widget ở trên).
  await expect(
    customerPage.getByRole('button', { name: 'Chat với shop, 1 tin chưa đọc', exact: true }),
  ).toBeVisible();
  await openCustomerChat(customerPage);
  await expect(customerBubble(customerPage, fromShop)).toBeVisible();
  await expect(customerFab(customerPage)).toHaveAccessibleName('Chat với shop');

  await expect(adminMessage(adminPage, fromShop)).toContainText('Đã xem');
});

test('C8: khách gõ → Admin thấy "Khách đang gõ…", ngừng gõ thì tắt', async ({
  adminPage,
  customerPage,
}) => {
  const opener = uniqueText('E2E gõ');
  await loginCustomer(customerPage, '/orders');
  await openCustomerChat(customerPage);
  await customerSend(customerPage, opener);
  await expectCustomerSent(customerPage, opener);

  await loginAdmin(adminPage, '/admin/inbox');
  await adminConversation(adminPage, opener).click();
  await expect(adminMessage(adminPage, opener)).toBeVisible();
  const typing = adminPage.getByRole('status').filter({ hasText: 'Khách đang gõ…' });
  await expect(typing).toHaveCount(0);

  await customerChat(customerPage)
    .getByRole('textbox', { name: 'Nội dung tin nhắn' })
    .pressSequentially('đang gõ dở');
  await expect(typing).toBeVisible();

  // Ngưỡng của kịch bản: SPEC "đang gõ tắt sau 3 giây" không gõ. 5 giây = 3 giây + độ trễ mạng/render;
  // chữ còn sau 5 giây là lỗi.
  await expect(typing).toHaveCount(0, { timeout: 5_000 });
});

test('C7: ack của chat:send bị mất → "Gửi lỗi" → "Gửi lại" dùng cùng clientId, Admin thấy đúng 1 tin', async ({
  adminPage,
  customerPage,
}) => {
  const lost = uniqueText('E2E mất ack');
  const sentinel = uniqueText('E2E sentinel');

  // Mạng chập chờn kiểu "tin tới server nhưng ack không về": chặn mọi frame server → trang có chứa tin
  // này (ack của `chat:send` và `chat:message` phát lại cho người gửi). Server đã lưu tin, khách thì
  // hết `ACK_TIMEOUT_MS` (5 giây, phần cố định của kịch bản) và báo "Gửi lỗi". "Gửi lại" phải dùng lại
  // `clientId` cũ để server trả tin đã lưu thay vì tạo tin thứ hai (D-020, D-121). `setOffline` không
  // tạo được tình huống này: khi offline client không gửi gì (`NOT_CONNECTED`), gửi lại kiểu nào cũng
  // chỉ ra một tin.
  let dropping = true;
  await customerPage.routeWebSocket(/\/socket\.io\//, (ws: WebSocketRoute) => {
    const server = ws.connectToServer();
    server.onMessage((message) => {
      if (dropping && typeof message === 'string' && message.includes(lost)) return;
      ws.send(message);
    });
  });

  await loginAdmin(adminPage, '/admin/inbox');
  await loginCustomer(customerPage, '/orders');
  await openCustomerChat(customerPage);
  await customerSend(customerPage, lost);

  // Admin nhận tin ngay: server đã lưu.
  await adminConversation(adminPage, lost).click();
  await expect(adminMessage(adminPage, lost)).toHaveCount(1);

  const bubble = customerBubble(customerPage, lost);
  await expect(bubble).toContainText('Gửi lỗi', { timeout: 10_000 });
  dropping = false;
  await bubble.getByRole('button', { name: 'Gửi lại' }).click();
  await expectCustomerSent(customerPage, lost);

  // Sentinel: tin gửi sau tới Admin thì mọi bản trùng (nếu có) của tin trước đã tới rồi.
  await customerSend(customerPage, sentinel);
  await expect(adminMessage(adminPage, sentinel)).toHaveCount(1);
  await expect(adminMessage(adminPage, lost)).toHaveCount(1);
  await expect(customerBubble(customerPage, lost)).toHaveCount(1);
  await expect(customerConnection(customerPage)).toBeVisible();
});

test('C9: chat là văn bản thuần, HTML của khách không chạy ở Admin', async ({
  adminPage,
  customerPage,
}) => {
  // Mã ngẫu nhiên đứng đầu và cả chuỗi dưới 80 ký tự: preview trong danh sách hội thoại bị cắt ở 80
  // (`PREVIEW_LENGTH`), cần thấy đủ chuỗi ở cả preview.
  const marker = uniqueText('X');
  const payload = `${marker} <img src=x onerror="window.__xss=1">`;

  await loginAdmin(adminPage, '/admin/inbox');
  await loginCustomer(customerPage, '/orders');
  await openCustomerChat(customerPage);
  await customerSend(customerPage, payload);
  await expectCustomerSent(customerPage, payload);

  await adminConversation(adminPage, marker).click();
  // Nguyên chuỗi hiện ra dạng chữ, trong thread và trong preview.
  await expect(adminThread(adminPage).getByText(payload, { exact: true })).toBeVisible();
  await expect(adminConversation(adminPage, payload)).toBeVisible();
  await expect(adminThread(adminPage).locator('img')).toHaveCount(0);

  const xss = () => window.__xss;
  expect(await adminPage.evaluate(xss)).toBeUndefined();
  expect(await customerPage.evaluate(xss)).toBeUndefined();
});

declare global {
  interface Window {
    __xss?: number;
  }
}
