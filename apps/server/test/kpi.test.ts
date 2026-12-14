import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS } from '../prisma/seed.js';
import { formatVnIso, startOfVnDay } from '../src/lib/time.js';
import { percentChange } from '../src/modules/kpi/kpi.service.js';
import { orderProfit } from '../src/modules/orders/order-profit.js';
import { errorOf } from './http.js';
import { bodyAs, kpiSeriesBody, kpiTodayBody } from './schemas.js';
import { createTestApp, createTestDb, tokenFor } from './setup.js';

/** 17:30 giờ VN ngày 13/12/2026. "Hôm nay" bắt đầu 2026-12-12T17:00Z. */
const NOW = new Date('2026-12-13T10:30:00.000Z');

const db = createTestDb('kpi');
const app = createTestApp(db.prisma, { clock: () => NOW });
let adminToken = '';

type Line = { price: number; cost: number; qty: number };
let nextNumber = 5000;

async function addOrder(createdAt: string, status: string, lines: Line[]) {
  const [customer, product] = await Promise.all([
    db.prisma.customer.findFirstOrThrow(),
    db.prisma.product.findFirstOrThrow(),
  ]);
  nextNumber += 1;
  await db.prisma.order.create({
    data: {
      number: nextNumber,
      code: `SP${nextNumber}`,
      customerId: customer.id,
      total: lines.reduce((sum, l) => sum + l.price * l.qty, 0),
      profit: orderProfit(lines),
      status,
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
      items: { create: lines.map((l) => ({ productId: product.id, name: product.name, ...l })) },
    },
  });
}

beforeAll(async () => {
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
  // Bỏ dữ liệu seed để số liệu hoàn toàn biết trước.
  await db.prisma.order.deleteMany();

  // Hôm nay (từ 2026-12-12T17:00Z)
  // A 09:00 VN: doanh thu 250.000, lợi nhuận 2×40.000 + 10.000 = 90.000
  await addOrder('2026-12-13T02:00:00Z', 'delivered', [
    { price: 100_000, cost: 60_000, qty: 2 },
    { price: 50_000, cost: 40_000, qty: 1 },
  ]);
  // B 00:10 VN: bán lỗ, doanh thu 300.000, lợi nhuận −30.000
  await addOrder('2026-12-12T17:10:00Z', 'pending', [{ price: 300_000, cost: 330_000, qty: 1 }]);
  // C đã huỷ: không tính vào doanh thu, số đơn, AOV, lợi nhuận
  await addOrder('2026-12-13T05:00:00Z', 'cancelled', [{ price: 999_000, cost: 1, qty: 1 }]);

  // Hôm qua, trong khoảng so sánh [2026-12-11T17:00Z, 2026-12-12T10:30Z]
  // D 10:00 VN: doanh thu 200.000, lợi nhuận 50.000
  await addOrder('2026-12-12T03:00:00Z', 'delivered', [{ price: 200_000, cost: 150_000, qty: 1 }]);
  // E 19:00 VN hôm qua: sau "cùng giờ hôm qua" → không vào khoảng so sánh, nhưng nằm trong series 24h
  await addOrder('2026-12-12T12:00:00Z', 'delivered', [{ price: 500_000, cost: 400_000, qty: 1 }]);
  // F 23:00 VN hôm kia: ngoài mọi khoảng
  await addOrder('2026-12-11T16:00:00Z', 'delivered', [{ price: 700_000, cost: 1, qty: 1 }]);
});

afterAll(async () => {
  await db.cleanup();
});

const get = (path: string) => request(app).get(path).set('Authorization', `Bearer ${adminToken}`);

describe('GET /kpi/today', () => {
  it('đúng doanh thu, số đơn, AOV, lợi nhuận; đơn cancelled không tính', async () => {
    const kpi = bodyAs(await get('/kpi/today').expect(200), kpiTodayBody);

    expect(kpi).toMatchObject({
      revenue: 550_000,
      orders: 2,
      aov: 275_000,
      estimatedProfit: 60_000,
      at: NOW.toISOString(),
    });
  });

  it('deltaPct so với cùng giờ hôm qua', async () => {
    const kpi = bodyAs(await get('/kpi/today').expect(200), kpiTodayBody);

    // Hôm qua tới 17:30 VN: chỉ đơn D → 200.000 / 1 đơn / AOV 200.000 / lợi nhuận 50.000.
    expect(kpi.deltaPct).toEqual({ revenue: 175, orders: 100, aov: 37.5, estimatedProfit: 20 });
  });

  it('khách → 403', async () => {
    const token = await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email);
    const res = await request(app).get('/kpi/today').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
  });
});

describe('GET /kpi/series', () => {
  it('đúng 24 điểm theo giờ Asia/Ho_Chi_Minh, liên tiếp, kết thúc ở giờ hiện tại', async () => {
    const { range, points } = bodyAs(await get('/kpi/series?range=24h').expect(200), kpiSeriesBody);

    expect(range).toBe('24h');
    expect(points).toHaveLength(24);
    expect(points[0]?.hour).toBe('2026-12-12T18:00:00+07:00');
    expect(points[23]?.hour).toBe('2026-12-13T17:00:00+07:00');
    points.forEach((point, i) => {
      expect(new Date(point.hour).getTime()).toBe(
        new Date('2026-12-12T11:00:00Z').getTime() + i * 3_600_000,
      );
    });
  });

  it('đơn được xếp vào đúng giờ VN; đơn huỷ và đơn ngoài 24h không tính', async () => {
    const { points } = bodyAs(await get('/kpi/series').expect(200), kpiSeriesBody);
    const nonZero = points.filter((p) => p.orders > 0).map((p) => [p.hour, p.revenue, p.orders]);

    expect(nonZero).toEqual([
      ['2026-12-12T19:00:00+07:00', 500_000, 1], // E
      ['2026-12-13T00:00:00+07:00', 300_000, 1], // B: 17:10Z hôm trước = 00:10 VN hôm sau
      ['2026-12-13T09:00:00+07:00', 250_000, 1], // A
    ]);
  });

  it('range khác 24h → 400', async () => {
    const res = await get('/kpi/series?range=7d');

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });
});

describe('hàm hỗ trợ', () => {
  it('percentChange: làm tròn 1 chữ số, hôm qua = 0 → null, mốc âm dùng trị tuyệt đối', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(1, 3)).toBe(-66.7);
    expect(percentChange(5, 0)).toBeNull();
    expect(percentChange(-50, -100)).toBe(50);
  });

  it('orderProfit: cộng (price − cost) × qty từng dòng, bán lỗ ra âm, đơn rỗng = 0', () => {
    expect(
      orderProfit([
        { price: 100_000, cost: 60_000, qty: 2 },
        { price: 50_000, cost: 40_000, qty: 1 },
      ]),
    ).toBe(90_000);
    expect(orderProfit([{ price: 300_000, cost: 330_000, qty: 1 }])).toBe(-30_000);
    expect(orderProfit([])).toBe(0);
  });

  it('mốc ngày và định dạng giờ Việt Nam', () => {
    expect(startOfVnDay(new Date('2026-12-12T16:59:59Z')).toISOString()).toBe(
      '2026-12-11T17:00:00.000Z',
    );
    expect(startOfVnDay(new Date('2026-12-12T17:00:00Z')).toISOString()).toBe(
      '2026-12-12T17:00:00.000Z',
    );
    expect(formatVnIso(new Date('2026-12-12T17:10:00Z'))).toBe('2026-12-13T00:10:00+07:00');
  });

  it('hôm qua không có đơn → deltaPct null', async () => {
    const emptyDb = createTestDb('kpi-empty');
    try {
      await emptyDb.prisma.order.deleteMany();
      const emptyApp = createTestApp(emptyDb.prisma, { clock: () => NOW });
      const token = await tokenFor(emptyDb.prisma, DEMO_ACCOUNTS.admin.email);
      const res = await request(emptyApp).get('/kpi/today').set('Authorization', `Bearer ${token}`);
      const kpi = bodyAs(res, kpiTodayBody);

      expect(kpi).toMatchObject({ revenue: 0, orders: 0, aov: 0, estimatedProfit: 0 });
      expect(kpi.deltaPct).toEqual({
        revenue: null,
        orders: null,
        aov: null,
        estimatedProfit: null,
      });
    } finally {
      await emptyDb.cleanup();
    }
  });
});
