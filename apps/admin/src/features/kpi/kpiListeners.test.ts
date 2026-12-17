import { addListener } from '@reduxjs/toolkit';
import { describe, expect, it, vi } from 'vitest';

import { eventsReceived } from '@/socket/socketActions';
import { makeStore } from '@/store';
import { authenticated } from '@/test/render';

import { KPI_SERIES_RANGE, kpiApi } from './kpiApi';
import { NOW_HOUR_MS, kpiSeries, kpiTick, kpiToday, mockKpiApi } from './kpi.fixtures';
import { SERIES_HOURS } from './kpiCachePatch';
import { HOUR_MS, formatVnHour } from './kpiTime';

/** Store thật + MSW; giữ subscription của 2 query như màn Overview đang mở. */
async function overviewStore(calls = mockKpiApi({})) {
  const store = makeStore({ auth: authenticated() });
  await store.dispatch(kpiApi.endpoints.getKpiToday.initiate());
  await store.dispatch(kpiApi.endpoints.getKpiSeries.initiate(KPI_SERIES_RANGE));
  const today = () => kpiApi.endpoints.getKpiToday.select()(store.getState());
  const series = () => kpiApi.endpoints.getKpiSeries.select(KPI_SERIES_RANGE)(store.getState());
  return { store, calls, today, series };
}

describe('listener kpi:tick', () => {
  it('ghi đè KPI hôm nay (giữ deltaPct) và điểm giờ hiện tại của series bằng một lần ghi cache', async () => {
    const { store, today, series } = await overviewStore();
    let cacheWrites = 0;
    store.dispatch(
      addListener({
        matcher: kpiApi.util.upsertQueryEntries.match,
        effect: () => {
          cacheWrites += 1;
        },
      }),
    );

    store.dispatch(eventsReceived([kpiTick({ revenue: 15_500_000, orders: 31 })]));

    expect(today().data).toMatchObject({
      revenue: 15_500_000,
      orders: 31,
      deltaPct: kpiToday().deltaPct,
    });
    expect(series().data?.points.at(-1)).toEqual({
      hour: formatVnHour(NOW_HOUR_MS),
      revenue: 1_500_000,
      orders: 3,
    });
    // Cả hai entry trong một upsertQueryEntries (D-053); cùng giờ nên không refetch.
    expect(cacheWrites).toBe(1);
    expect(today().status).toBe('fulfilled');
  });

  it('tick tới trước khi REST xong → bỏ qua, không tạo cache', () => {
    mockKpiApi({});
    const store = makeStore({ auth: authenticated() });

    store.dispatch(eventsReceived([kpiTick()]));

    expect(kpiApi.endpoints.getKpiToday.select()(store.getState()).data).toBeUndefined();
  });

  it('tick sang giờ VN mới → series thêm điểm (vẫn 24) và tải lại /kpi/today để lấy deltaPct mới', async () => {
    const calls = mockKpiApi({
      today: () =>
        calls.today === 1
          ? kpiToday()
          : kpiToday({
              at: '2026-12-16T08:00:06.000Z',
              deltaPct: { revenue: 5, orders: 1, aov: 2, estimatedProfit: 3 },
            }),
    });
    const { store, today, series } = await overviewStore(calls);

    store.dispatch(
      eventsReceived([kpiTick({ revenue: 16_000_000, at: '2026-12-16T08:00:05.000Z' })]),
    );

    expect(series().data?.points).toHaveLength(SERIES_HOURS);
    expect(series().data?.points.at(-1)?.hour).toBe(formatVnHour(NOW_HOUR_MS + HOUR_MS));
    // Chờ phía "server": request thứ hai tới /kpi/today và response của nó vào cache.
    await vi.waitFor(() => {
      expect(calls.today).toBe(2);
      expect(today().data?.deltaPct.revenue).toBe(5);
    });
    expect(calls.series).toHaveLength(1);
  });

  it('tick cùng giờ → không tải lại /kpi/today', async () => {
    const { store, calls, today } = await overviewStore();

    store.dispatch(eventsReceived([kpiTick({ at: '2026-12-16T07:59:59.000Z' })]));

    // invalidateTags chạy đồng bộ trong middleware: nếu có refetch thì query đã ở trạng thái pending.
    expect(today().status).toBe('fulfilled');
    expect(calls.today).toBe(1);
  });

  it('tick cách điểm cuối hơn 1 giờ → tải lại /kpi/series', async () => {
    const calls = mockKpiApi({
      series: () =>
        calls.series.length === 1 ? kpiSeries() : kpiSeries(NOW_HOUR_MS + 2 * HOUR_MS),
    });
    const { store, series } = await overviewStore(calls);

    store.dispatch(eventsReceived([kpiTick({ at: '2026-12-16T09:10:00.000Z' })]));

    await vi.waitFor(() => {
      expect(calls.series).toHaveLength(2);
      expect(series().data?.points.at(-1)?.hour).toBe(formatVnHour(NOW_HOUR_MS + 2 * HOUR_MS));
    });
  });
});
