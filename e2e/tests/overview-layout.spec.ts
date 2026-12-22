/**
 * Overview không dịch layout khi thẻ KPI có dữ liệu (D-133).
 *
 * Lighthouse mobile của T21 (D-124) đo CLS 0,145 ở `/admin` ở cả 5 lượt, chỉ một nguồn: skeleton mặc định
 * của `Card loading` thấp hơn thẻ KPI thật, nên lúc `/kpi/today` về mọi khối bên dưới bị đẩy xuống. jsdom
 * không có layout, nên chiều cao chỉ đo được trong trình duyệt thật.
 *
 * Cách đo: giữ response `/kpi/today` bằng một promise (không chờ theo thời gian), đo hộp của 4 thẻ đang tải
 * và đỉnh khối biểu đồ, thả response, chờ 4 thẻ thật có số (điều kiện DOM), đo lại. Lệch ≤ 1 px: chừa
 * phần làm tròn toạ độ dưới pixel, vẫn đủ chặt để bắt một dòng chữ cỡ khác (mutant S5).
 *
 * Project `parallel`: chỉ đọc trang, không tạo hay sửa dữ liệu.
 */
import type { Page } from '@playwright/test';

import { loginAdmin } from '../support/app.ts';
import { expect, test } from '../support/fixtures.ts';

const METRICS = ['revenue', 'orders', 'aov', 'estimatedProfit'] as const;

/** 412 × 823: màn Lighthouse mobile (thẻ xếp 1 cột). 1280 × 800: desktop của E2E (4 cột, thẻ hẹp nhất). */
const VIEWPORTS = [
  { width: 412, height: 823 },
  { width: 1280, height: 800 },
] as const;

const TOLERANCE_PX = 1;

type Layout = { cards: Record<(typeof METRICS)[number], number>; chartTop: number };

async function measure(page: Page): Promise<Layout> {
  const cards = {} as Layout['cards'];
  for (const metric of METRICS) {
    const box = await page.locator(`[data-metric="${metric}"]`).boundingBox();
    if (!box) throw new Error(`Không đo được thẻ ${metric}`);
    cards[metric] = box.height;
  }
  const chart = await page.locator('[data-block="revenue-chart"]').boundingBox();
  if (!chart) throw new Error('Không đo được khối biểu đồ');
  // Toạ độ trong tài liệu (không phụ thuộc vị trí cuộn).
  const scrollY = await page.evaluate(() => window.scrollY);
  return { cards, chartTop: chart.y + scrollY };
}

for (const viewport of VIEWPORTS) {
  test(`Overview ${String(viewport.width)}×${String(viewport.height)}: thẻ KPI đang tải cao bằng thẻ thật, khối biểu đồ không dịch`, async ({
    adminPage,
  }) => {
    await adminPage.setViewportSize(viewport);

    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    // Chỉ giữ request đầu; request sau (sang giờ mới, D-055) đi thẳng vì gate đã mở.
    await adminPage.route(
      (url) => url.pathname.endsWith('/kpi/today'),
      async (route) => {
        held = true;
        await gate;
        await route.continue();
      },
    );

    await loginAdmin(adminPage, '/admin');
    await expect.poll(() => held).toBe(true);
    await expect(adminPage.locator('[data-metric][aria-busy="true"]')).toHaveCount(METRICS.length);
    const loading = await measure(adminPage);

    release();
    await expect(adminPage.locator('[data-metric][role="group"]')).toHaveCount(METRICS.length);
    await expect(adminPage.locator('[data-metric] [data-kpi-value]')).toHaveCount(METRICS.length);
    await expect(adminPage.locator('[aria-busy="true"][data-metric]')).toHaveCount(0);
    const loaded = await measure(adminPage);

    for (const metric of METRICS) {
      expect(
        Math.abs(loaded.cards[metric] - loading.cards[metric]),
        `Chiều cao thẻ ${metric}: đang tải ${String(loading.cards[metric])} px, có số ${String(loaded.cards[metric])} px`,
      ).toBeLessThanOrEqual(TOLERANCE_PX);
    }
    expect(
      Math.abs(loaded.chartTop - loading.chartTop),
      `Đỉnh khối biểu đồ: ${String(loading.chartTop)} → ${String(loaded.chartTop)} px`,
    ).toBeLessThanOrEqual(TOLERANCE_PX);
  });
}
