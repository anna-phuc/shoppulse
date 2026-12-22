/**
 * Overview không dịch layout khi thẻ KPI có dữ liệu (D-133), ở MỌI trạng thái delta (D-136).
 *
 * Lighthouse mobile của T21 (D-124) đo CLS 0,145 ở `/admin` ở cả 5 lượt, chỉ một nguồn: skeleton mặc định
 * của `Card loading` thấp hơn thẻ KPI thật, nên lúc `/kpi/today` về mọi khối bên dưới bị đẩy xuống. jsdom
 * không có layout, nên chiều cao chỉ đo được trong trình duyệt thật.
 *
 * Cách đo: giữ response `/kpi/today` bằng một promise (không chờ theo thời gian), đo hộp của 4 thẻ đang tải
 * và đỉnh khối biểu đồ, thả response, chờ 4 thẻ thật có số (điều kiện DOM), đo lại. Lệch ≤ 1 px: chừa
 * phần làm tròn toạ độ dưới pixel, vẫn đủ chặt để bắt một dòng chữ cỡ khác (mutant S5).
 *
 * Trạng thái delta (D-136): skeleton không biết trạng thái sắp tới, nên thẻ thật phải cao bằng skeleton ở
 * cả 4 trạng thái `up` / `down` / `flat` / `none`. Server tính `deltaPct` theo GIỜ THẬT (`kpi.service`
 * `getToday`: "hôm qua" là từ 00:00 hôm qua tới now − 24 h; lúc 00:01 khoảng đó dài 1 phút nên cả 4 số là
 * `null`). Để test không xanh/đỏ tuỳ giờ chạy, test lấy response thật bằng `route.fetch()` rồi ghi đè
 * `deltaPct` theo trạng thái cần đo. Ghi đè MỌI response `/kpi/today`, không chỉ request đầu: `kpi:tick`
 * không mang `deltaPct` (`applyTickToToday` giữ bản của REST), nhưng khi tick sang giờ VN mới
 * (`tickStartsNewHour`) listener tải lại `/kpi/today`, và socket nối lại cũng tải lại query lỗi (D-123); các
 * response đó cũng phải giữ trạng thái đã chọn. Trước và sau khi đo, test khẳng định 4 thẻ có đúng
 * `data-trend`, nên một lần tải lại lọt số thật sẽ làm test đỏ thay vì đo nhầm trạng thái.
 *
 * Project `parallel`: chỉ đọc trang, không tạo hay sửa dữ liệu.
 */
import type { Page } from '@playwright/test';
import type { KpiDeltaPct } from '@shoppulse/shared-types';

import { loginAdmin } from '../support/app.ts';
import { expect, test } from '../support/fixtures.ts';

const METRICS = ['revenue', 'orders', 'aov', 'estimatedProfit'] as const;

/**
 * 412 × 823: màn Lighthouse mobile (thẻ xếp 1 cột). 768 × 1024: breakpoint `md` (2 cột). 1280 × 800:
 * desktop của E2E (4 cột). Ở 768 và 1280 thẻ chỉ rộng ~200 px, dòng delta có thể xuống hàng.
 */
const VIEWPORTS = [
  { width: 412, height: 823 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
] as const;

/** `deltaPct` ghi đè cho cả 4 chỉ số, và `data-trend` mà `DeltaIndicator` phải vẽ. */
const STATES = [
  { trend: 'up', pct: 12.5 },
  { trend: 'down', pct: -12.5 },
  { trend: 'flat', pct: 0 },
  { trend: 'none', pct: null },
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

/** `data-trend` của mọi dòng delta trong 4 thẻ, đọc một lần (không chờ). */
function trendsOf(page: Page): Promise<(string | null)[]> {
  return page
    .locator('[data-metric] [data-trend]')
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-trend')));
}

/**
 * Dòng delta của thẻ revenue: chiều cao, và bề rộng nội dung từ mép trái phần số tới mép phải nhãn (con
 * đầu → con cuối của dòng). Khi dòng không xuống hàng, đó là bề rộng cần để vừa một dòng; D-136 so số này
 * của trạng thái `up` ở 412 px với ngưỡng 280 px của container query.
 */
function deltaLine(page: Page): Promise<{ height: number; contentWidth: number }> {
  return page.locator('[data-metric="revenue"] [data-trend]').evaluate((element) => {
    const first = element.firstElementChild?.getBoundingClientRect();
    const last = element.lastElementChild?.getBoundingClientRect();
    return {
      height: element.getBoundingClientRect().height,
      contentWidth: first && last ? last.right - first.left : 0,
    };
  });
}

for (const state of STATES) {
  for (const viewport of VIEWPORTS) {
    test(`Overview ${String(viewport.width)}×${String(viewport.height)}, delta ${state.trend}: thẻ KPI đang tải cao bằng thẻ thật, khối biểu đồ không dịch`, async ({
      adminPage,
    }, testInfo) => {
      await adminPage.setViewportSize(viewport);

      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let held = false;
      const deltaPct: KpiDeltaPct = {
        revenue: state.pct,
        orders: state.pct,
        aov: state.pct,
        estimatedProfit: state.pct,
      };
      // Chỉ giữ request đầu (request sau đi thẳng vì gate đã mở); MỌI response đều bị ghi đè `deltaPct`.
      await adminPage.route(
        (url) => url.pathname.endsWith('/kpi/today'),
        async (route) => {
          held = true;
          await gate;
          const response = await route.fetch();
          const body: unknown = await response.json();
          if (typeof body !== 'object' || body === null) {
            throw new Error('/kpi/today không trả về object');
          }
          await route.fulfill({ response, json: { ...body, deltaPct } });
        },
      );

      await loginAdmin(adminPage, '/admin');
      await expect.poll(() => held).toBe(true);
      await expect(adminPage.locator('[data-metric][aria-busy="true"]')).toHaveCount(
        METRICS.length,
      );
      // Thẻ đang tải chưa có `data-trend`: dòng delta giữ chỗ không mang trạng thái nào.
      await expect(adminPage.locator('[data-metric] [data-trend]')).toHaveCount(0);
      const loading = await measure(adminPage);

      release();
      await expect(adminPage.locator('[data-metric][role="group"]')).toHaveCount(METRICS.length);
      await expect(adminPage.locator('[data-metric] [data-kpi-value]')).toHaveCount(METRICS.length);
      await expect(adminPage.locator('[aria-busy="true"][data-metric]')).toHaveCount(0);
      // Trước khi đo: cả 4 thẻ đúng trạng thái đã ghi đè.
      await expect(
        adminPage.locator(`[data-metric][role="group"] [data-trend="${state.trend}"]`),
      ).toHaveCount(METRICS.length);
      const loaded = await measure(adminPage);
      const line = await deltaLine(adminPage);
      // Sau khi đo: đọc lại một lần, không chờ; trang không bị đổi sang trạng thái khác giữa chừng.
      expect(await trendsOf(adminPage)).toEqual(METRICS.map(() => state.trend));

      // Số đo cho bảng chiều cao của PR: một dòng trên log (CI) và tệp đính kèm trong báo cáo.
      const report = { viewport, trend: state.trend, loading, loaded, deltaLine: line };
      console.log(`[overview-layout] ${JSON.stringify(report)}`);
      await testInfo.attach('do-cao.json', {
        body: JSON.stringify(report, null, 2),
        contentType: 'application/json',
      });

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
}
