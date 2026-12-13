import type {
  KpiDeltaPct,
  KpiRange,
  KpiSeriesPoint,
  KpiSeriesResponse,
  KpiSnapshot,
  KpiToday,
} from '@shoppulse/shared-types';

import type { PrismaClient } from '../../db/client.js';
import { systemClock, type Clock } from '../../lib/clock.js';
import { DAY_MS, HOUR_MS, formatVnIso, startOfHour, startOfVnDay } from '../../lib/time.js';

type Totals = Omit<KpiSnapshot, 'at'>;

/** % thay đổi làm tròn 1 chữ số; hôm qua bằng 0 thì không so được → null. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

export function createKpiService({
  prisma,
  clock = systemClock,
}: {
  prisma: PrismaClient;
  clock?: Clock;
}) {
  /**
   * Doanh thu, số đơn, AOV, lợi nhuận của các đơn tạo trong [from, to), bỏ qua đơn `cancelled`.
   * Lợi nhuận = Σ (price − cost) × qty theo snapshot dòng hàng (D-004: số nguyên đồng).
   */
  async function totals(from: Date, to: Date): Promise<Totals> {
    const rows = await prisma.order.findMany({
      where: { createdAt: { gte: from, lt: to }, status: { not: 'cancelled' } },
      select: { total: true, items: { select: { price: true, cost: true, qty: true } } },
    });
    const revenue = rows.reduce((sum, row) => sum + row.total, 0);
    const estimatedProfit = rows.reduce(
      (sum, row) =>
        sum + row.items.reduce((acc, item) => acc + (item.price - item.cost) * item.qty, 0),
      0,
    );
    const orders = rows.length;
    return {
      revenue,
      orders,
      aov: orders === 0 ? 0 : Math.round(revenue / orders),
      estimatedProfit,
    };
  }

  /** KPI từ 00:00 hôm nay (giờ VN, D-102) tới hiện tại. Dùng lại cho `kpi:tick` ở T05. */
  async function getSnapshot(now: Date = clock()): Promise<KpiSnapshot> {
    return {
      ...(await totals(startOfVnDay(now), new Date(now.getTime() + 1))),
      at: now.toISOString(),
    };
  }

  return {
    getSnapshot,

    /** Hôm nay so với cùng khoảng hôm qua: 00:00 hôm qua → (hiện tại − 24h). */
    async getToday(): Promise<KpiToday> {
      const now = clock();
      const today = await getSnapshot(now);
      const yesterday = await totals(
        new Date(startOfVnDay(now).getTime() - DAY_MS),
        new Date(now.getTime() - DAY_MS + 1),
      );
      const deltaPct: KpiDeltaPct = {
        revenue: percentChange(today.revenue, yesterday.revenue),
        orders: percentChange(today.orders, yesterday.orders),
        aov: percentChange(today.aov, yesterday.aov),
        estimatedProfit: percentChange(today.estimatedProfit, yesterday.estimatedProfit),
      };
      return { ...today, deltaPct };
    },

    /** 24 giờ gần nhất (gồm giờ hiện tại), mỗi điểm là một giờ theo Asia/Ho_Chi_Minh. */
    async getSeries(range: KpiRange): Promise<KpiSeriesResponse> {
      const now = clock();
      const hours = 24;
      const first = new Date(startOfHour(now).getTime() - (hours - 1) * HOUR_MS);
      const rows = await prisma.order.findMany({
        where: { createdAt: { gte: first, lte: now }, status: { not: 'cancelled' } },
        select: { total: true, createdAt: true },
      });
      const points: KpiSeriesPoint[] = Array.from({ length: hours }, (_, i) => ({
        hour: formatVnIso(new Date(first.getTime() + i * HOUR_MS)),
        revenue: 0,
        orders: 0,
      }));
      for (const row of rows) {
        const point = points[Math.floor((row.createdAt.getTime() - first.getTime()) / HOUR_MS)];
        if (point) {
          point.revenue += row.total;
          point.orders += 1;
        }
      }
      return { range, points };
    },
  };
}

export type KpiService = ReturnType<typeof createKpiService>;
