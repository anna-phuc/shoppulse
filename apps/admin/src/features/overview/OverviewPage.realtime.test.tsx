import type { SyncedEvent } from '@shoppulse/shared-types';
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { kpiTick } from '@/features/kpi/kpi.fixtures';
import { mockReducedMotion } from '@/features/kpi/reducedMotion.fixtures';
import { makeOrder } from '@/features/orders/orders.fixtures';
import { orderCreated } from '@/socket/realtimeEvents.fixtures';
import { eventsReceived } from '@/socket/socketActions';
import { authenticated, renderWithStore } from '@/test/render';

import { block, feedItems, kpiCard, mockOverviewApi, shownKpiValue } from './overview.fixtures';
import { OverviewPage } from './OverviewPage';

afterEach(() => {
  vi.restoreAllMocks();
});

const NBSP = ' ';

async function renderLive() {
  mockReducedMotion(true);
  const calls = mockOverviewApi();
  const view = renderWithStore(<OverviewPage />, { auth: authenticated() });
  await screen.findByRole('group', { name: 'Doanh thu hôm nay' });
  await waitFor(() => {
    expect(feedItems()).toHaveLength(10);
  });
  await within(block('revenue-chart')).findByRole('figure');
  const receive = (...events: SyncedEvent[]) => {
    act(() => {
      view.store.dispatch(eventsReceived(events));
    });
  };
  return { ...view, calls, receive };
}

/** Đơn mới thứ `n`, tạo sau mọi đơn đang có. */
const newOrder = (n: number) =>
  orderCreated(
    makeOrder({
      id: `o_live_${String(n)}`,
      code: `SP9${String(n).padStart(3, '0')}`,
      customerName: `Khách mới ${String(n)}`,
      createdAt: new Date(Date.parse('2026-12-16T07:10:00.000Z') + n * 1_000).toISOString(),
    }),
  );

const codes = () => feedItems().map((item) => item.querySelector('strong')?.textContent);

describe('Overview realtime: kpi:tick', () => {
  it('tick → 4 thẻ hiện số mới; % so với hôm qua giữ nguyên; biểu đồ cập nhật giờ hiện tại', async () => {
    const { receive } = await renderLive();
    const deltaBefore = kpiCard('Số đơn').querySelector('[data-trend]')?.textContent;

    receive(kpiTick({ revenue: 15_500_000, orders: 31, aov: 500_000, estimatedProfit: -200_000 }));

    // upsertQueryEntries của RTK Query được auto-batch: store báo subscriber ở nhịp kế tiếp, nên chờ
    // UI phản ánh sự kiện (không chờ một khoảng thời gian cố định).
    await waitFor(() => {
      expect(shownKpiValue('Doanh thu hôm nay')).toBe(`15.500.000${NBSP}₫`);
    });
    expect(shownKpiValue('Số đơn')).toBe('31');
    expect(shownKpiValue('Giá trị đơn trung bình (AOV)')).toBe(`500.000${NBSP}₫`);
    expect(shownKpiValue('Lợi nhuận ước tính')).toBe(`-200.000${NBSP}₫`);
    expect(kpiCard('Số đơn').querySelector('[data-trend]')?.textContent).toBe(deltaBefore);
    // Mô tả cho trình đọc màn hình của biểu đồ đọc từ cùng dữ liệu series: 15,5 tr − 14 tr của các
    // giờ trước trong ngày.
    expect(within(block('revenue-chart')).getByText(/giờ hiện tại 1\.500\.000/)).toBeTruthy();
  });
});

describe('Overview realtime: live feed', () => {
  it('15 order:created trong một lô → feed giữ đúng 10 đơn mới nhất, mới nhất ở đầu', async () => {
    const { receive } = await renderLive();

    receive(...Array.from({ length: 15 }, (_, i) => newOrder(i + 1)));

    expect(codes()).toEqual(
      Array.from({ length: 10 }, (_, i) => `SP9${String(15 - i).padStart(3, '0')}`),
    );
  });

  it('15 order:created ở 15 lô (kèm một lô gửi lại trùng) → vẫn 10 đơn mới nhất, không trùng', async () => {
    const { receive } = await renderLive();

    const events = Array.from({ length: 15 }, (_, i) => newOrder(i + 1));
    for (const event of events) receive(event);
    receive(...events.slice(-3));

    expect(codes()).toEqual(
      Array.from({ length: 10 }, (_, i) => `SP9${String(15 - i).padStart(3, '0')}`),
    );
  });

  it('đơn mới hiện tên khách từ payload và được highlight; đơn cũ không', async () => {
    const { receive } = await renderLive();

    receive(newOrder(1));

    const [first, second] = feedItems();
    expect(first?.textContent).toContain('Khách mới 1');
    expect(first?.hasAttribute('data-highlighted')).toBe(true);
    expect(second?.hasAttribute('data-highlighted')).toBe(false);
  });
});
