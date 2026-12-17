import type { KpiSeriesResponse } from '@shoppulse/shared-types';
import { describe, expect, it } from 'vitest';

import { makeOrder } from '@/features/orders/orders.fixtures';
import { orderUpdated, toOrder } from '@/socket/realtimeEvents.fixtures';

import {
  NOW,
  NOW_HOUR_MS,
  kpiSeries,
  kpiTick,
  kpiToday,
  orderCancelled,
  snapshot,
} from './kpi.fixtures';
import {
  applyTickToToday,
  latestTick,
  patchKpiSeries,
  SERIES_HOURS,
  tickStartsNewHour,
} from './kpiCachePatch';
import { HOUR_MS, formatVnHour, vnDayStartMs, vnHourStartMs } from './kpiTime';

const hourIso = (ms: number) => formatVnHour(ms);
const lastPoint = (series: KpiSeriesResponse) => series.points.at(-1);
const pointAt = (series: KpiSeriesResponse, iso: string) =>
  series.points.find((point) => point.hour === iso);

describe('giờ Việt Nam', () => {
  it('đầu giờ, đầu ngày và chuỗi giờ đúng dạng server (+07:00)', () => {
    const at = Date.parse(NOW); // 14:20 VN
    expect(vnHourStartMs(at)).toBe(NOW_HOUR_MS);
    expect(hourIso(NOW_HOUR_MS)).toBe('2026-12-16T14:00:00+07:00');
    expect(vnDayStartMs(at)).toBe(Date.parse('2026-12-16T00:00:00+07:00'));
    // 23:30 UTC ngày 16 = 06:30 VN ngày 17.
    expect(hourIso(vnHourStartMs(Date.parse('2026-12-16T23:30:00Z')))).toBe(
      '2026-12-17T06:00:00+07:00',
    );
  });
});

describe('getKpiToday ← kpi:tick', () => {
  it('ghi đè 4 số và `at`, giữ nguyên deltaPct của REST', () => {
    const today = kpiToday();
    const tick = snapshot({
      revenue: 20_000_000,
      orders: 40,
      aov: 500_000,
      estimatedProfit: -5,
      at: '2026-12-16T07:25:00.000Z',
    });

    expect(applyTickToToday(today, tick)).toEqual({ ...tick, deltaPct: today.deltaPct });
  });

  it('tick có `at` cũ hơn dữ liệu đang có bị bỏ (trả chính object cũ)', () => {
    const today = kpiToday({ at: '2026-12-16T07:25:00.000Z' });
    const stale = snapshot({ revenue: 1, at: '2026-12-16T07:24:59.000Z' });

    expect(applyTickToToday(today, stale)).toBe(today);
    expect(tickStartsNewHour(today, stale)).toBe(false);
  });

  it('chỉ báo "sang giờ mới" khi tick thuộc giờ VN sau giờ của `at` đang cache', () => {
    const today = kpiToday(); // 14:20 VN
    expect(tickStartsNewHour(today, snapshot({ at: '2026-12-16T07:59:59.000Z' }))).toBe(false);
    expect(tickStartsNewHour(today, snapshot({ at: '2026-12-16T08:00:01.000Z' }))).toBe(true);
  });

  it('lô có nhiều tick → dùng tick cuối', () => {
    const first = kpiTick({ revenue: 1 });
    const last = kpiTick({ revenue: 2 });
    expect(latestTick([first, last])?.revenue).toBe(2);
    expect(latestTick([])).toBeNull();
  });
});

describe('getKpiSeries ← kpi:tick', () => {
  // Series mẫu: mỗi giờ 1.000.000 ₫ / 2 đơn; 00:00–13:00 VN hôm nay là 14 giờ = 14.000.000 ₫ / 28 đơn.

  it('cùng giờ: điểm cuối = tổng ngày của tick − các giờ trước đó cùng ngày; vẫn 24 điểm', () => {
    const series = kpiSeries();
    const { series: next, refetch } = patchKpiSeries(series, [
      kpiTick({ revenue: 15_500_000, orders: 31 }),
    ]);

    expect(refetch).toBe(false);
    expect(next.points).toHaveLength(SERIES_HOURS);
    expect(lastPoint(next)).toEqual({ hour: hourIso(NOW_HOUR_MS), revenue: 1_500_000, orders: 3 });
    expect(next.points.slice(0, -1)).toEqual(series.points.slice(0, -1));
  });

  it('giờ mới: thêm điểm mới ở cuối, bỏ điểm cũ nhất, vẫn đúng 24 điểm', () => {
    const series = kpiSeries();
    const nextHour = NOW_HOUR_MS + HOUR_MS; // 15:00 VN
    const { series: next, refetch } = patchKpiSeries(series, [
      kpiTick({ revenue: 16_200_000, orders: 32, at: '2026-12-16T08:00:05.000Z' }),
    ]);

    expect(refetch).toBe(false);
    expect(next.points).toHaveLength(SERIES_HOURS);
    expect(next.points[0]?.hour).toBe(series.points[1]?.hour);
    // 00:00–14:00 VN = 15 giờ = 15.000.000 ₫ / 30 đơn.
    expect(lastPoint(next)).toEqual({ hour: hourIso(nextHour), revenue: 1_200_000, orders: 2 });
  });

  it('qua 0 giờ: điểm đầu ngày mới = tổng của tick (không trừ các giờ hôm qua)', () => {
    const elevenPm = Date.parse('2026-12-16T23:00:00+07:00');
    const { series: next } = patchKpiSeries(kpiSeries(elevenPm), [
      kpiTick({ revenue: 300_000, orders: 1, at: '2026-12-16T17:05:00.000Z' }), // 00:05 VN 17/12
    ]);

    expect(next.points).toHaveLength(SERIES_HOURS);
    expect(lastPoint(next)).toEqual({
      hour: '2026-12-17T00:00:00+07:00',
      revenue: 300_000,
      orders: 1,
    });
  });

  it('tick cách điểm cuối hơn 1 giờ → không bịa các giờ thiếu, báo tải lại', () => {
    const series = kpiSeries();
    const patch = patchKpiSeries(series, [kpiTick({ at: '2026-12-16T09:10:00.000Z' })]); // 16:10 VN

    expect(patch).toEqual({ series, refetch: true });
    expect(patch.series).toBe(series);
  });

  it('tick của giờ trước điểm cuối → bỏ qua', () => {
    const series = kpiSeries();
    expect(patchKpiSeries(series, [kpiTick({ at: '2026-12-16T06:59:00.000Z' })]).series).toBe(
      series,
    );
  });

  it('số trong cache lệch làm điểm âm → chặn ở 0', () => {
    const { series: next } = patchKpiSeries(kpiSeries(), [kpiTick({ revenue: 10, orders: 0 })]);
    expect(lastPoint(next)).toMatchObject({ revenue: 0, orders: 0 });
  });
});

describe('getKpiSeries ← đơn bị huỷ', () => {
  const tenAm = Date.parse('2026-12-16T10:00:00+07:00');
  // Đơn tạo 10:15 VN, 400.000 ₫.
  const order = toOrder(
    makeOrder({
      id: 'o_cancel',
      total: 400_000,
      createdAt: '2026-12-16T03:15:00.000Z',
      status: 'confirmed',
    }),
  );

  it('huỷ đơn của giờ trước → điểm giờ tạo đơn giảm đúng; điểm giờ hiện tại không đổi sau tick kế tiếp', () => {
    // Tick trước khi huỷ: hôm nay 15.000.000 ₫ / 30 đơn → giờ 14h = 1.000.000 ₫ / 2 đơn.
    const before = patchKpiSeries(kpiSeries(), [
      kpiTick({ revenue: 15_000_000, orders: 30 }),
    ]).series;
    expect(lastPoint(before)).toMatchObject({ revenue: 1_000_000, orders: 2 });

    // Server huỷ đơn rồi phát tick (tổng ngày giảm 400.000 ₫ / 1 đơn); cùng một lô, đúng thứ tự seq.
    const { series: after } = patchKpiSeries(before, [
      orderCancelled(order),
      kpiTick({ revenue: 14_600_000, orders: 29, at: '2026-12-16T07:21:00.000Z' }),
    ]);

    expect(pointAt(after, hourIso(tenAm))).toMatchObject({ revenue: 600_000, orders: 1 });
    expect(lastPoint(after)).toMatchObject({ revenue: 1_000_000, orders: 2 });
  });

  it('đơn tạo ngoài cửa sổ 24 giờ, hoặc order:updated không phải huỷ → series không đổi', () => {
    const series = kpiSeries();
    const old = { ...order, createdAt: '2026-12-14T03:00:00.000Z' };
    expect(patchKpiSeries(series, [orderCancelled(old)]).series).toBe(series);
    expect(
      patchKpiSeries(series, [orderUpdated({ ...order, status: 'packing', version: 3 })]).series,
    ).toBe(series);
  });
});
