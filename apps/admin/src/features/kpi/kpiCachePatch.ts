import type {
  KpiSeriesPoint,
  KpiSeriesResponse,
  KpiSnapshot,
  KpiToday,
  Order,
  SyncedEvent,
} from '@shoppulse/shared-types';
import { createNextState } from '@reduxjs/toolkit';

import { HOUR_MS, formatVnHour, vnDayStartMs, vnHourStartMs } from './kpiTime';

/** Số điểm của biểu đồ 24 giờ (server trả đúng chừng này, điểm cuối là giờ hiện tại). */
export const SERIES_HOURS = 24;

/** `kpi:tick` cuối cùng trong lô (chỉ bản mới nhất có ý nghĩa), `null` nếu lô không có. */
export function latestTick(events: readonly SyncedEvent[]): KpiSnapshot | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const item = events[i];
    if (item?.event === 'kpi:tick') return item.envelope.payload;
  }
  return null;
}

/** Tick cũ hơn dữ liệu đang có (ví dụ response REST hạ cánh sau tick): bỏ. */
export function isStaleTick(today: KpiToday, tick: KpiSnapshot): boolean {
  return Date.parse(tick.at) < Date.parse(today.at);
}

/**
 * Ghi đè 4 số của `getKpiToday` bằng tick. `deltaPct` giữ nguyên bản của REST: tick không mang
 * `deltaPct` (D-055), listener tải lại `/kpi/today` khi sang giờ mới. Tick cũ → trả chính `today`.
 */
export function applyTickToToday(today: KpiToday, tick: KpiSnapshot): KpiToday {
  if (isStaleTick(today, tick)) return today;
  return {
    ...today,
    revenue: tick.revenue,
    orders: tick.orders,
    aov: tick.aov,
    estimatedProfit: tick.estimatedProfit,
    at: tick.at,
  };
}

/** Tick đã sang một giờ VN mới so với `at` đang cache → `deltaPct` cần tải lại. */
export function tickStartsNewHour(today: KpiToday, tick: KpiSnapshot): boolean {
  return (
    !isStaleTick(today, tick) &&
    vnHourStartMs(Date.parse(tick.at)) > vnHourStartMs(Date.parse(today.at))
  );
}

/**
 * Áp một tick lên các điểm (draft). Trả `false` khi tick cách điểm cuối hơn một giờ: không biết các
 * giờ ở giữa, phải tải lại cả series.
 *
 * Điểm của giờ tick = tổng của **cả ngày** trong tick − tổng các điểm trước đó cùng ngày VN. Không
 * cộng dồn chênh lệch giữa hai tick, nên lỡ tick không làm lệch số, và qua 0 giờ tự đúng (điểm đầu
 * ngày = tổng ngày mới).
 */
function applyTick(points: KpiSeriesPoint[], tick: KpiSnapshot): boolean {
  const last = points.at(-1);
  if (!last) return true;
  const hour = vnHourStartMs(Date.parse(tick.at));
  const lastHour = Date.parse(last.hour);
  if (hour < lastHour) return true;
  if (hour > lastHour + HOUR_MS) return false;

  let current = last;
  if (hour > lastHour) {
    if (points.length >= SERIES_HOURS) points.shift();
    current = { hour: formatVnHour(hour), revenue: 0, orders: 0 };
    points.push(current);
  }

  const dayStart = vnDayStartMs(hour);
  let revenue = tick.revenue;
  let orders = tick.orders;
  for (const point of points) {
    if (point === current) continue;
    if (Date.parse(point.hour) >= dayStart) {
      revenue -= point.revenue;
      orders -= point.orders;
    }
  }
  // Âm chỉ khi số trong cache lệch với server (ví dụ một đơn bị trừ hai lần, D-055): không vẽ cột âm.
  current.revenue = Math.max(0, revenue);
  current.orders = Math.max(0, orders);
  return true;
}

/**
 * Đơn bị huỷ không còn tính vào doanh thu (KPI và series bỏ đơn `cancelled`): trừ khỏi điểm của giờ
 * **tạo đơn**, nếu giờ đó còn trong cửa sổ. Nhờ vậy tick sau không dồn phần trừ đó vào giờ hiện tại.
 * `cancelled` là trạng thái cuối và realtime-client bỏ sự kiện trùng theo seq, nên mỗi đơn trừ một lần.
 */
function subtractCancelled(points: KpiSeriesPoint[], order: Order): void {
  const hour = vnHourStartMs(Date.parse(order.createdAt));
  const point = points.find((candidate) => Date.parse(candidate.hour) === hour);
  if (!point) return;
  point.revenue = Math.max(0, point.revenue - order.total);
  point.orders = Math.max(0, point.orders - 1);
}

export type SeriesPatch = {
  /** Chính `series` nếu không có gì đổi. */
  series: KpiSeriesResponse;
  /** Có khoảng trống không bù được: tải lại `/kpi/series`. */
  refetch: boolean;
};

/**
 * Áp một lô lên series, theo đúng thứ tự seq: `kpi:tick` cập nhật (hoặc thêm) điểm của giờ hiện
 * tại, `order:updated` sang `cancelled` trừ khỏi giờ tạo đơn.
 */
export function patchKpiSeries(
  series: KpiSeriesResponse,
  events: readonly SyncedEvent[],
): SeriesPatch {
  let refetch = false;
  const next = createNextState(series, (draft) => {
    for (const item of events) {
      if (item.event === 'kpi:tick') {
        if (!applyTick(draft.points, item.envelope.payload)) {
          refetch = true;
          return;
        }
      } else if (item.event === 'order:updated' && item.envelope.payload.status === 'cancelled') {
        subtractCancelled(draft.points, item.envelope.payload);
      }
    }
  });
  return { series: refetch ? series : next, refetch };
}

/** Lô có sự kiện nào làm đổi KPI không. */
export function affectsKpi(events: readonly SyncedEvent[]): boolean {
  return events.some(
    (item) =>
      item.event === 'kpi:tick' ||
      (item.event === 'order:updated' && item.envelope.payload.status === 'cancelled'),
  );
}
