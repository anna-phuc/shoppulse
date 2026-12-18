/**
 * Thao tác chat trên hai app. Mọi tin E2E chứa id ngẫu nhiên để lọc đúng tin của test, vì hội thoại của
 * khách demo dài thêm sau mỗi lượt chạy.
 */
import { randomUUID } from 'node:crypto';

import type { Locator, Page } from '@playwright/test';

import { expect } from './fixtures.ts';

export const uniqueText = (prefix: string) => `${prefix} ${randomUUID()}`;

// ---- Customer ----

export const customerFab = (page: Page) => page.getByRole('button', { name: /^Chat với shop/ });

export const customerChat = (page: Page) => page.getByRole('dialog', { name: 'Chat với shop' });

/** Một bong bóng tin trong widget của khách (mỗi tin là một `li` trong vùng "Tin nhắn"). */
export const customerBubble = (page: Page, text: string) =>
  customerChat(page)
    .getByRole('region', { name: 'Tin nhắn' })
    .getByRole('listitem')
    .filter({ hasText: text });

export async function openCustomerChat(page: Page): Promise<void> {
  await customerFab(page).click();
  await expect(customerChat(page)).toBeVisible();
}

export async function closeCustomerChat(page: Page): Promise<void> {
  await customerChat(page).getByRole('button', { name: 'Đóng chat' }).click();
  await expect(customerChat(page)).toBeHidden();
}

/** Khách gõ và bấm "Gửi" (widget đang mở). Không chờ server: test tự chờ điều nó cần. */
export async function customerSend(page: Page, text: string): Promise<void> {
  const chat = customerChat(page);
  await chat.getByRole('textbox', { name: 'Nội dung tin nhắn' }).fill(text);
  await chat.getByRole('button', { name: 'Gửi', exact: true }).click();
}

/** Tin của khách đã được server lưu: có bong bóng và không còn "Đang gửi…". */
export async function expectCustomerSent(page: Page, text: string): Promise<void> {
  const bubble = customerBubble(page, text);
  await expect(bubble).toHaveCount(1);
  await expect(bubble).not.toContainText('Đang gửi…');
  await expect(bubble).not.toContainText('Gửi lỗi');
}

// ---- Admin ----

export const adminConversationList = (page: Page) =>
  page.getByRole('list', { name: 'Danh sách hội thoại' });

/** Mục hội thoại có preview chứa `text` (preview là tin cuối). */
export const adminConversation = (page: Page, text: string) =>
  adminConversationList(page).getByRole('button').filter({ hasText: text });

export const adminThread = (page: Page) => page.getByRole('log', { name: /^Tin nhắn với / });

export const adminMessage = (page: Page, text: string): Locator =>
  adminThread(page).getByRole('listitem').filter({ hasText: text });

export async function adminSend(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Nội dung tin nhắn' }).fill(text);
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
}

/** Tin của admin đã được server lưu (không còn "Đang gửi…"). */
export async function expectAdminSent(page: Page, text: string): Promise<void> {
  const message = adminMessage(page, text);
  await expect(message).toHaveCount(1);
  await expect(message).not.toContainText('Đang gửi…');
  await expect(message).not.toContainText('Không gửi được');
}
