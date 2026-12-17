import type {
  KpiSeriesPoint,
  KpiSeriesResponse,
  KpiSnapshot,
  KpiToday,
  Order,
  SyncedEvent,
} from '@shoppulse/shared-types';
import { http, HttpResponse, type JsonBodyType } from 'msw';

import { api, server } from '@/test/msw';

import { HOUR_MS, formatVnHour } from './kpiTime';

/** 14:20 ngày 16/12/2026 giờ VN (07:20 UTC). */
export const NOW = '2026-12-16T07:20:00.000Z';
/** Đầu giờ VN chứa `NOW`: 14:00 VN. */
export const NOW_HOUR_MS = Date.parse('2026-12-16T14:00:00+07:00');

export function kpiToday(overrides: Partial<KpiToday> = {}): KpiToday {
  return {
    revenue: 12_500_000,
    orders: 25,
    aov: 500_000,
    estimatedProfit: 3_100_000,
    at: NOW,
    deltaPct: { revenue: 8.1, orders: -12.3, aov: 0, estimatedProfit: null },
    ...overrides,
  };
}

/**
 * 24 điểm, điểm cuối là giờ `lastHourMs`. Mặc định mỗi giờ 1.000.000 ₫ / 2 đơn, nên từ 00:00 tới
 * 14:00 VN (15 giờ cùng ngày) là 15.000.000 ₫ / 30 đơn.
 */
export function kpiSeries(
  lastHourMs = NOW_HOUR_MS,
  value: (hourMs: number, index: number) => Pick<KpiSeriesPoint, 'revenue' | 'orders'> = () => ({
    revenue: 1_000_000,
    orders: 2,
  }),
): KpiSeriesResponse {
  const points = Array.from({ length: 24 }, (_, index) => {
    const hourMs = lastHourMs - (23 - index) * HOUR_MS;
    return { hour: formatVnHour(hourMs), ...value(hourMs, index) };
  });
  return { range: '24h', points };
}

let seq = 50_000;

export function snapshot(overrides: Partial<KpiSnapshot> = {}): KpiSnapshot {
  return {
    revenue: 15_000_000,
    orders: 30,
    aov: 500_000,
    estimatedProfit: 3_600_000,
    at: NOW,
    ...overrides,
  };
}

export function kpiTick(overrides: Partial<KpiSnapshot> = {}): SyncedEvent {
  seq += 1;
  const payload = snapshot(overrides);
  return { event: 'kpi:tick', envelope: { seq, ts: payload.at, payload } };
}

export function orderCancelled(order: Order): SyncedEvent {
  seq += 1;
  const payload: Order = { ...order, status: 'cancelled', version: order.version + 1 };
  return { event: 'order:updated', envelope: { seq, ts: payload.updatedAt, payload } };
}

type Responder<T> = () => T | Response | Promise<T | Response>;

async function toResponse(value: JsonBodyType | Response | Promise<JsonBodyType | Response>) {
  const resolved = await value;
  return resolved instanceof Response ? resolved : HttpResponse.json(resolved);
}

/** Handler MSW cho `/kpi/today` và `/kpi/series`; ghi lại request để test chờ phía "server". */
export function mockKpiApi(options: {
  today?: Responder<KpiToday>;
  series?: Responder<KpiSeriesResponse>;
}) {
  const calls = { today: 0, series: [] as URL[] };
  server.use(
    http.get(api('/kpi/today'), () => {
      calls.today += 1;
      return toResponse((options.today ?? (() => kpiToday()))());
    }),
    http.get(api('/kpi/series'), ({ request }) => {
      calls.series.push(new URL(request.url));
      return toResponse((options.series ?? (() => kpiSeries()))());
    }),
  );
  return calls;
}

export const serverError = () =>
  HttpResponse.json({ error: { code: 'INTERNAL', message: 'Lỗi máy chủ' } }, { status: 500 });
