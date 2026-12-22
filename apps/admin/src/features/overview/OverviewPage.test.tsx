import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { theme as antdTheme } from 'antd';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { kpiSeries, kpiToday, serverError } from '@/features/kpi/kpi.fixtures';
import { mockReducedMotion } from '@/features/kpi/reducedMotion.fixtures';
import { authenticated, renderWithStore } from '@/test/render';
import { THEMES } from '@/theme/tokens';

import {
  block,
  feedItems,
  kpiCard,
  mockOverviewApi,
  RECENT_ROWS,
  shownKpiValue,
} from './overview.fixtures';
import { OverviewPage } from './OverviewPage';

afterEach(() => {
  vi.restoreAllMocks();
});

function renderOverview(options: Parameters<typeof mockOverviewApi>[0] = {}, theme?: 'dark') {
  mockReducedMotion(true);
  const calls = mockOverviewApi(options);
  const view = renderWithStore(<OverviewPage />, {
    auth: authenticated(),
    ...(theme ? { ui: { theme } } : {}),
  });
  return { ...view, calls };
}

const NBSP = ' ';

describe('Overview: tải trang', () => {
  it('4 thẻ KPI, biểu đồ và 10 đơn mới nhất (request `pageSize=10`, không lọc)', async () => {
    const { calls } = renderOverview();

    expect(await screen.findByRole('group', { name: 'Doanh thu hôm nay' })).toBeTruthy();
    expect(shownKpiValue('Doanh thu hôm nay')).toBe(`12.500.000${NBSP}₫`);
    expect(shownKpiValue('Số đơn')).toBe('25');
    expect(shownKpiValue('Giá trị đơn trung bình (AOV)')).toBe(`500.000${NBSP}₫`);
    expect(shownKpiValue('Lợi nhuận ước tính')).toBe(`3.100.000${NBSP}₫`);

    expect(await within(block('revenue-chart')).findByRole('figure')).toBeTruthy();

    await waitFor(() => {
      expect(feedItems()).toHaveLength(10);
    });
    const query = calls.orders.list[0]?.searchParams;
    expect(query?.get('pageSize')).toBe('10');
    expect([...(query?.keys() ?? [])]).toEqual(['pageSize']);
  });

  it('dòng feed: mã, khách, tiền; link mở Drawer của đơn trên màn Orders', async () => {
    renderOverview();
    const first = (await screen.findByText('SP7000')).closest('li');
    if (!first) throw new Error('Không thấy dòng SP7000');

    expect(within(first).getByText('Khách 0')).toBeTruthy();
    expect(first.textContent).toContain(`1.250.000${NBSP}₫`);
    expect(within(first).getByRole('link').getAttribute('href')).toBe(
      `/admin/orders?order=${RECENT_ROWS[0]?.id ?? ''}`,
    );
  });
});

describe('Overview: lỗi riêng từng khối', () => {
  it('/kpi/series lỗi → chỉ khối biểu đồ báo lỗi, thẻ KPI và feed vẫn hiện; "Thử lại" tải lại được', async () => {
    let failSeries = true;
    const user = userEvent.setup();
    const { calls } = renderOverview({
      series: () => (failSeries ? serverError() : kpiSeries()),
    });

    const chart = block('revenue-chart');
    expect(await within(chart).findByText('Không tải được biểu đồ doanh thu.')).toBeTruthy();
    // Các khối khác không bị ảnh hưởng.
    expect(shownKpiValue('Doanh thu hôm nay')).toBe(`12.500.000${NBSP}₫`);
    await waitFor(() => {
      expect(feedItems()).toHaveLength(10);
    });
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    failSeries = false;
    const before = calls.kpi.series.length;
    await user.click(within(chart).getByRole('button', { name: /Thử lại/ }));

    expect(await within(chart).findByRole('figure')).toBeTruthy();
    expect(calls.kpi.series.length).toBe(before + 1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('/kpi/today lỗi → chỉ khối KPI báo lỗi; biểu đồ và feed vẫn hiện', async () => {
    renderOverview({ today: serverError });

    expect(await screen.findByText('Không tải được KPI hôm nay.')).toBeTruthy();
    expect(await within(block('revenue-chart')).findByRole('figure')).toBeTruthy();
    await waitFor(() => {
      expect(feedItems()).toHaveLength(10);
    });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('/orders lỗi → chỉ feed báo lỗi', async () => {
    renderOverview({ orders: serverError });

    expect(await screen.findByText('Không tải được đơn mới nhất.')).toBeTruthy();
    expect(shownKpiValue('Số đơn')).toBe('25');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});

describe('Overview: % so với cùng giờ hôm qua', () => {
  const deltaOf = (title: string) => {
    const element = kpiCard(title).querySelector<HTMLElement>('[data-trend]');
    if (!element) throw new Error(`Thẻ ${title} không có delta`);
    return element;
  };
  const coloured = (element: HTMLElement) => element.querySelector<HTMLElement>('[style]');

  it('deltaPct âm → dấu "−" (U+2212) và màu đỏ; dương → "+" và màu xanh; null → không so được', async () => {
    renderOverview({
      today: () =>
        kpiToday({ deltaPct: { revenue: 8.1, orders: -12.3, aov: 0, estimatedProfit: null } }),
    });
    await screen.findByRole('group', { name: 'Số đơn' });

    const down = deltaOf('Số đơn');
    expect(down.textContent).toContain('−12,3%');
    expect(down.textContent).not.toContain('-12');
    // Theme sáng: đỏ đậm `red7` (#cf1322), đủ tương phản cho chữ nhỏ.
    expect(coloured(down)?.style.color).toBe('rgb(207, 19, 34)');

    const up = deltaOf('Doanh thu hôm nay');
    expect(up.textContent).toContain('+8,1%');
    expect(coloured(up)?.style.color).toBe('rgb(35, 120, 4)');

    expect(deltaOf('Giá trị đơn trung bình (AOV)').textContent).toContain('0%');
    expect(deltaOf('Lợi nhuận ước tính').textContent).toContain('Chưa có số liệu hôm qua');
  });

  it('theme tối: âm vẫn có dấu "−", màu đỏ sáng của theme tối', async () => {
    renderOverview(
      {
        today: () => kpiToday({ deltaPct: { revenue: -3, orders: 1, aov: 1, estimatedProfit: 1 } }),
      },
      'dark',
    );
    await screen.findByRole('group', { name: 'Doanh thu hôm nay' });

    const down = deltaOf('Doanh thu hôm nay');
    expect(down.textContent).toContain('−3%');
    // `colorErrorTextHover` của theme tối, lấy từ chính theme (seed đỏ của theme tối đổi ở D-127). jsdom đổi hex
    // sang rgb() khi đọc lại, nên so với token đã qua cùng phép đổi. Không phải đỏ đậm `red7` của theme sáng.
    const asCss = (color: string) => {
      const probe = document.createElement('span');
      probe.style.color = color;
      return probe.style.color;
    };
    const color = coloured(down)?.style.color;
    expect(color).toBe(asCss(antdTheme.getDesignToken(THEMES.dark).colorErrorTextHover));
    expect(color).not.toBe(asCss(antdTheme.getDesignToken(THEMES.light).red7));
  });
});
