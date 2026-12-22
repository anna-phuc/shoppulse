/**
 * Quét accessibility tự động bằng axe-core (T21, D-124).
 *
 * Phạm vi: 5 trang × theme sáng/tối (Admin `/admin/login`, Admin `/admin`, Admin `/admin/orders`, Customer
 * `/orders`, Customer `/orders/[id]`), thêm Admin có Drawer chi tiết đơn đang mở và Customer có widget chat
 * đang mở, Admin `/admin/login` khi lỗi validate của form đang hiện (chữ lỗi màu `colorError`, D-127), và
 * `/admin/login` khi chuột nằm trên nút primary / nút default (màu hover, D-134).
 * Luật: WCAG 2.0/2.1/2.2 mức A và AA. Test đỏ khi có vi phạm `serious` hoặc `critical`; vi phạm
 * `moderate` và `minor` ghi vào annotation để xem trong report, không làm đỏ. Số kết quả `incomplete` (axe
 * không tự kết luận được, ví dụ tương phản chữ trên nền ảnh/gradient) cũng ghi annotation, để biết còn bao
 * nhiêu chỗ phải kiểm tay.
 *
 * Quét với `prefers-reduced-motion: reduce`: test song song khác tạo đơn, đơn mới trượt vào feed Overview đúng
 * lúc axe đọc màu thì chữ đang mờ dần bị báo thiếu tương phản. App tắt hiệu ứng này khi giảm chuyển động.
 *
 * axe chỉ bắt được phần lỗi kiểm tra máy móc được (tên, role, tương phản, cấu trúc ARIA). Live region có
 * đọc đúng lúc hay không, thứ tự focus có hợp lý không thì vẫn phải thử tay bằng trình đọc màn hình.
 *
 * Project `parallel`: mỗi test chỉ đọc trang (tạo đơn riêng khi cần đơn). Mở widget chat gửi `chat:read`
 * vào hội thoại chung của khách demo; không test nào trong project `parallel` dùng chat, còn project
 * `serial` (có test chat) chạy sau project này (`dependencies`).
 */
import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Locator, Page, TestInfo } from '@playwright/test';

import { loginAdmin, loginCustomer } from '../support/app.ts';
import { openCustomerChat } from '../support/chat.ts';
import { expect, test } from '../support/fixtures.ts';
import { ADMIN_URL } from '../support/ports.ts';
import { createOrder } from '../support/server.ts';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const BLOCKING_IMPACTS = new Set(['serious', 'critical']);
const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];

type Violation = Awaited<ReturnType<AxeBuilder['analyze']>>['violations'][number];

function describeViolation(v: Violation): string {
  const targets = v.nodes
    .slice(0, 5)
    .map(
      (node) =>
        `    - ${node.target.join(' ')}: ${node.failureSummary?.split('\n').join(' ') ?? ''}`,
    )
    .join('\n');
  const more = v.nodes.length > 5 ? `\n    … và ${String(v.nodes.length - 5)} phần tử nữa` : '';
  return `[${v.impact ?? 'không rõ'}] ${v.id}: ${v.help} (${v.helpUrl})\n${targets}${more}`;
}

/**
 * Quét cả trang hiện tại.
 * Ghi mọi vi phạm vào annotation và attachment, chỉ khẳng định trên `serious`/`critical`.
 */
async function scan(page: Page, testInfo: TestInfo): Promise<void> {
  // Chờ các animation có điểm dừng (Drawer trượt vào, mask mờ dần, widget chat mở) chạy xong: quét giữa
  // chừng thì axe đọc màu đang pha với nền và báo tương phản sai. Chờ sự kiện `finished` của Web
  // Animations, không chờ theo thời gian; animation lặp vô hạn (spinner) bị bỏ qua.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  await testInfo.attach('axe-violations.json', {
    body: JSON.stringify(results.violations, null, 2),
    contentType: 'application/json',
  });
  await testInfo.attach('axe-incomplete.json', {
    body: JSON.stringify(results.incomplete, null, 2),
    contentType: 'application/json',
  });
  testInfo.annotations.push({
    type: 'axe-incomplete',
    description:
      results.incomplete.length === 0
        ? '0'
        : `${String(results.incomplete.length)}: ${results.incomplete
            .map((r) => `${r.id} (${String(r.nodes.length)})`)
            .join(', ')}`,
  });
  for (const v of results.violations.filter((v) => !BLOCKING_IMPACTS.has(v.impact ?? ''))) {
    testInfo.annotations.push({
      type: `axe-${v.impact ?? 'unknown'}`,
      description: `${v.id} (${String(v.nodes.length)})`,
    });
  }
  const blocking = results.violations.filter((v) => BLOCKING_IMPACTS.has(v.impact ?? ''));
  expect(blocking.map(describeViolation).join('\n\n'), 'Vi phạm serious/critical').toBe('');
}

/** Theme Admin lấy từ cookie (D-042), server SSR đúng theme ngay lần paint đầu. */
async function setAdminTheme(context: BrowserContext, page: Page, theme: Theme): Promise<void> {
  await context.addCookies([{ name: 'sp_admin_theme', value: theme, url: ADMIN_URL }]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

async function expectAdminTheme(page: Page, theme: Theme): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/**
 * Rê chuột lên nút rồi chờ màu hover thật sự được áp (D-134), để `scan()` chấm đúng trạng thái hover. Màu mong đợi
 * đọc từ biến CSS hover của chính nút AntD (`--ant-btn-bg-color-hover`, `--ant-btn-text-color-hover`), quy về
 * `rgb()` bằng một phần tử thử, nên test không ghim mã màu. Màu hover phải khác màu thường, nếu không thì
 * `toHaveCSS` không chứng minh được gì.
 */
async function hoverAndExpect(
  button: Locator,
  property: 'background-color' | 'color',
  variables: { normal: string; hover: string },
): Promise<void> {
  const resolve = (name: string) =>
    button.evaluate((element, variable) => {
      const probe = document.createElement('span');
      probe.style.color = getComputedStyle(element).getPropertyValue(variable).trim();
      document.body.append(probe);
      const rgb = getComputedStyle(probe).color;
      probe.remove();
      return rgb;
    }, name);
  const normal = await resolve(variables.normal);
  const hover = await resolve(variables.hover);
  expect(hover, 'màu hover khác màu thường').not.toBe(normal);
  await button.hover();
  await expect(button).toHaveCSS(property, hover);
}

/** Customer theo hệ điều hành khi chưa chọn (`InitColorSchemeScript`, class `light`/`dark` trên `<html>`). */
async function setCustomerTheme(page: Page, theme: Theme): Promise<void> {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
}

async function expectCustomerTheme(page: Page, theme: Theme): Promise<void> {
  await expect(page.locator('html')).toHaveClass(new RegExp(`(^|\\s)${theme}(\\s|$)`));
}

for (const theme of THEMES) {
  test.describe(`axe, theme ${theme === 'light' ? 'sáng' : 'tối'}`, () => {
    test(`Admin /admin/login (${theme})`, async ({ adminContext, adminPage }, testInfo) => {
      await setAdminTheme(adminContext, adminPage, theme);
      await adminPage.goto('/admin/login');
      await expectAdminTheme(adminPage, theme);
      await expect(adminPage.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeVisible();
      await scan(adminPage, testInfo);
    });

    test(`Admin /admin/login có lỗi form (${theme})`, async ({
      adminContext,
      adminPage,
    }, testInfo) => {
      const loginRequests: string[] = [];
      adminPage.on('request', (request) => {
        if (request.url().includes('/auth/login')) loginRequests.push(request.url());
      });
      await setAdminTheme(adminContext, adminPage, theme);
      await adminPage.goto('/admin/login');
      await expectAdminTheme(adminPage, theme);
      // Submit form rỗng: lỗi validate phía client hiện ngay, không gửi request đăng nhập (không gõ mật khẩu,
      // không đụng rate limit của server). Submit bằng Enter trong ô Email, không click: click để chuột nằm
      // trên nút chính, axe đọc màu hover (chữ trắng trên tím hover 3,77:1 sáng, 4,39:1 tối), là chuyện khác
      // với chữ lỗi form mà test này kiểm (D-127).
      await adminPage.getByLabel('Email').press('Enter');
      await expect(adminPage.getByText('Vui lòng nhập email', { exact: true })).toBeVisible();
      await expect(adminPage.getByText('Vui lòng nhập mật khẩu', { exact: true })).toBeVisible();
      await scan(adminPage, testInfo);
      expect(loginRequests, 'form rỗng không được gửi request đăng nhập').toEqual([]);
    });

    // Trạng thái hover (D-134): axe chấm màu đang hiển thị, nên rê chuột lên nút rồi mới quét. Không bấm, không gửi
    // request. Trạng thái active (bấm giữ) chỉ kiểm bằng unit `tokens.test`.
    test(`Admin /admin/login nút primary khi hover (${theme})`, async ({
      adminContext,
      adminPage,
    }, testInfo) => {
      await setAdminTheme(adminContext, adminPage, theme);
      await adminPage.goto('/admin/login');
      await expectAdminTheme(adminPage, theme);
      const submit = adminPage.getByRole('button', { name: 'Đăng nhập', exact: true });
      await hoverAndExpect(submit, 'background-color', {
        normal: '--ant-btn-bg-color',
        hover: '--ant-btn-bg-color-hover',
      });
      await scan(adminPage, testInfo);
    });

    test(`Admin /admin/login nút default khi hover (${theme})`, async ({
      adminContext,
      adminPage,
    }, testInfo) => {
      await setAdminTheme(adminContext, adminPage, theme);
      await adminPage.goto('/admin/login');
      await expectAdminTheme(adminPage, theme);
      const demo = adminPage.getByRole('button', { name: 'Dùng tài khoản demo' });
      await hoverAndExpect(demo, 'color', {
        normal: '--ant-btn-text-color',
        hover: '--ant-btn-text-color-hover',
      });
      await scan(adminPage, testInfo);
    });

    test(`Admin /admin (${theme})`, async ({ adminContext, adminPage }, testInfo) => {
      await setAdminTheme(adminContext, adminPage, theme);
      await loginAdmin(adminPage, '/admin');
      await expectAdminTheme(adminPage, theme);
      // Chờ các khối có dữ liệu thật (Skeleton đã thay bằng nội dung).
      await expect(
        adminPage.getByRole('list', { name: 'Đơn mới nhất' }).getByRole('listitem').first(),
      ).toBeVisible();
      await expect(
        adminPage.locator('[data-block="revenue-chart"] .recharts-surface').first(),
      ).toBeVisible();
      await scan(adminPage, testInfo);
    });

    test(`Admin /admin/orders (${theme})`, async ({ api, adminContext, adminPage }, testInfo) => {
      const order = await createOrder(api);
      await setAdminTheme(adminContext, adminPage, theme);
      await loginAdmin(adminPage, '/admin/orders');
      await expectAdminTheme(adminPage, theme);
      // Bảng đã có dữ liệu thật: đơn vừa tạo là đơn mới nhất, nằm ở trang 1. Không mở Drawer.
      await expect(adminPage.getByRole('row').filter({ hasText: order.code })).toBeVisible();
      await expect(adminPage.getByRole('dialog')).toHaveCount(0);
      // Số trang đang chọn: axe không chấm chữ chỉ 1 ký tự (để ở `incomplete`, "content is too short"), nên kiểm
      // màu trực tiếp (D-134). Theme tối: DARK_BRAND_TEXT #9590ff (6,76:1 trên #141414); mặc định `colorPrimary`
      // tối #463fc6 chỉ 2,44:1. Theme sáng giữ `colorPrimary` #4f46e5 (6,29:1 trên nền trắng).
      await expect(adminPage.getByRole('button', { name: 'Trang 1', exact: true })).toHaveCSS(
        'color',
        theme === 'dark' ? 'rgb(149, 144, 255)' : 'rgb(79, 70, 229)',
      );
      await scan(adminPage, testInfo);
    });

    test(`Admin Drawer chi tiết đơn (${theme})`, async ({
      api,
      adminContext,
      adminPage,
    }, testInfo) => {
      const order = await createOrder(api);
      await setAdminTheme(adminContext, adminPage, theme);
      await loginAdmin(adminPage, `/admin/orders?order=${order.id}`);
      await expectAdminTheme(adminPage, theme);
      const drawer = adminPage.getByRole('dialog');
      await expect(drawer.getByText(order.code)).toBeVisible();
      await expect(drawer.getByRole('button', { name: 'Xác nhận', exact: true })).toBeVisible();
      // Quét cả trang khi Drawer mở: nền bị che phải `aria-hidden`/inert đúng, Drawer có tên.
      await scan(adminPage, testInfo);
    });

    test(`Customer /orders (${theme})`, async ({ api, customerPage }, testInfo) => {
      const order = await createOrder(api);
      await setCustomerTheme(customerPage, theme);
      await loginCustomer(customerPage, '/orders');
      await expectCustomerTheme(customerPage, theme);
      await expect(
        customerPage.getByRole('heading', { name: new RegExp(`#${order.code}$`) }),
      ).toBeVisible();
      await scan(customerPage, testInfo);
    });

    test(`Customer /orders/[id] (${theme})`, async ({ api, customerPage }, testInfo) => {
      const order = await createOrder(api);
      await setCustomerTheme(customerPage, theme);
      await loginCustomer(customerPage, `/orders/${order.id}`);
      await expectCustomerTheme(customerPage, theme);
      await expect(customerPage.getByText(order.code).first()).toBeVisible();
      await scan(customerPage, testInfo);
    });

    test(`Customer widget chat đang mở (${theme})`, async ({ customerPage }, testInfo) => {
      await setCustomerTheme(customerPage, theme);
      await loginCustomer(customerPage, '/orders');
      await expectCustomerTheme(customerPage, theme);
      await openCustomerChat(customerPage);
      await scan(customerPage, testInfo);
    });
  });
}
