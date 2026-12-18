/**
 * Thao tác chung trên giao diện: đăng nhập bằng nút "Dùng tài khoản demo" và chờ kết nối realtime.
 * Chỉ chờ điều kiện (auto-wait của `expect`), không chờ theo thời gian.
 */
import type { Page } from '@playwright/test';

import { expect } from './fixtures.ts';

/** Badge kết nối của Admin ở trạng thái "Live" (`aria-live`, chữ trong Tag). */
export const adminLive = (page: Page) => page.getByText('Live', { exact: true });

/** Badge kết nối của Customer: `role="img"` với tên là trạng thái (D-117). */
export const customerConnection = (page: Page, label = 'Đã kết nối') =>
  page.getByRole('img', { name: label, exact: true });

/**
 * Đăng nhập Admin rồi về `target` (qua `?next=`), chờ socket "Live". `origin` chỉ cần khi context không
 * có `baseURL` của Admin (C10: một context dùng cho cả hai app).
 */
export async function loginAdmin(page: Page, target = '/admin', origin = ''): Promise<void> {
  await page.goto(`${origin}/admin/login?next=${encodeURIComponent(target)}`);
  await page.getByRole('button', { name: 'Dùng tài khoản demo' }).click();
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.waitForURL((url) => `${url.pathname}${url.search}` === target);
  await expect(adminLive(page)).toBeVisible();
}

/**
 * Đăng nhập Customer rồi về `target` (qua `?next=`), chờ socket "Đã kết nối". Nút "Dùng tài khoản
 * demo" của Customer điền và gửi luôn (khác Admin chỉ điền form).
 */
export async function loginCustomer(page: Page, target = '/orders', origin = ''): Promise<void> {
  await page.goto(`${origin}/login?next=${encodeURIComponent(target)}`);
  await page.getByRole('button', { name: 'Dùng tài khoản demo' }).click();
  await page.waitForURL((url) => `${url.pathname}${url.search}` === target);
  await expect(customerConnection(page)).toBeVisible();
}

/** Card đơn trên Portal khách: `CardActionArea` là link, tiêu đề `h2` là "Đơn #<mã>". */
export const customerOrderCard = (page: Page, code: string) =>
  page
    .getByRole('link')
    .filter({ has: page.getByRole('heading', { name: new RegExp(`#${code}$`) }) });

/**
 * Chờ bảng Orders có dữ liệu thật: dòng đầu chứa mã đơn. Lúc đang tải, AntD vẫn render một dòng giữ chỗ
 * (rỗng), nên `row.nth(1)` "visible" chưa có nghĩa là đã tải xong. Đi offline khi request trang còn đang
 * chạy thì request lỗi, cache không có dữ liệu để sự kiện bù vá vào (test sai, không phải app sai).
 */
export async function waitForOrdersTable(page: Page): Promise<void> {
  await expect(page.getByRole('row').nth(1)).toContainText(/SP\d+/);
}

/** Dòng đơn trong bảng Orders của Admin. */
export const adminOrderRow = (page: Page, code: string) =>
  page.getByRole('row').filter({ has: page.getByText(code, { exact: true }) });

/** Thời điểm hiện tại theo đồng hồ của Node (đo thời gian phản hồi, ghi vào annotation). */
export const now = () => performance.now();
