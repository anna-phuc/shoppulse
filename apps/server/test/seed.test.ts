import {
  ORDER_STATUSES,
  customerSchema,
  orderStatusSchema,
  roleSchema,
  type OrderStatus,
} from '@shoppulse/shared-types';
import { afterAll, describe, expect, it } from 'vitest';

import type { PrismaClient } from '../src/db/client.js';
import { verifyPassword } from '../src/modules/auth/password.js';
import { DEMO_ACCOUNTS, SEED_COUNTS, seed, statusPath, vnHour } from '../prisma/seed.js';
import { createTestDb } from './setup.js';

const NOW = new Date('2026-12-12T09:30:00.000Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const dbA = createTestDb('seed-a');
const dbB = createTestDb('seed-b');

afterAll(async () => {
  await Promise.all([dbA.cleanup(), dbB.cleanup()]);
});

/** Ảnh chụp dữ liệu không phụ thuộc id do DB sinh. */
async function snapshot(prisma: PrismaClient) {
  const orders = await prisma.order.findMany({
    orderBy: { number: 'asc' },
    include: { items: { orderBy: { name: 'asc' } }, customer: { select: { email: true } } },
  });
  return {
    customers: await prisma.customer.findMany({
      orderBy: { email: 'asc' },
      select: { name: true, email: true, phone: true },
    }),
    products: await prisma.product.findMany({
      orderBy: { sku: 'asc' },
      select: {
        sku: true,
        name: true,
        price: true,
        cost: true,
        stock: true,
        lowStockThreshold: true,
      },
    }),
    orders: orders.map((o) => ({
      code: o.code,
      customer: o.customer.email,
      status: o.status,
      version: o.version,
      total: o.total,
      createdAt: o.createdAt.toISOString(),
      items: o.items.map((i) => [i.name, i.qty, i.price, i.cost]),
    })),
    messages: await prisma.message.count(),
  };
}

const summaryA = await seed(dbA.prisma, { now: NOW });
const summaryB = await seed(dbB.prisma, { now: NOW });

describe('seed cố định', () => {
  it('hai DB khác nhau, cùng now → cùng số đơn, cùng doanh thu, cùng dữ liệu', async () => {
    expect(summaryB).toEqual(summaryA);
    expect(await snapshot(dbB.prisma)).toEqual(await snapshot(dbA.prisma));
  });

  it('chạy lại lần 2 trên cùng DB → xoá dữ liệu cũ, kết quả như lần 1', async () => {
    const before = await snapshot(dbA.prisma);
    const again = await seed(dbA.prisma, { now: NOW });

    expect(again).toEqual(summaryA);
    expect(await snapshot(dbA.prisma)).toEqual(before);
    expect(await dbA.prisma.user.count()).toBe(2);
  });

  it('doanh thu trong summary = tổng total của đơn không bị huỷ', async () => {
    const { _sum } = await dbA.prisma.order.aggregate({
      _sum: { total: true },
      where: { status: { not: 'cancelled' } },
    });

    expect(summaryA.revenue).toBe(_sum.total);
    expect(summaryA.revenue).toBeGreaterThan(0);
  });
});

describe('số lượng và quy tắc dữ liệu', () => {
  const prisma = dbA.prisma;

  it('đúng số lượng theo yêu cầu', async () => {
    expect(await prisma.customer.count()).toBe(50);
    expect(await prisma.product.count()).toBe(30);
    expect(await prisma.order.count()).toBe(200);
    expect(await prisma.conversation.count()).toBe(10);
    expect(summaryA).toMatchObject({ customers: 50, products: 30, orders: 200, conversations: 10 });
  });

  it('2 tài khoản demo: mật khẩu đã hash bcrypt, vai trò hợp lệ, khách gắn với Customer', async () => {
    const users = await prisma.user.findMany({ orderBy: { email: 'asc' } });

    expect(users.map((u) => u.email)).toEqual([
      DEMO_ACCOUNTS.admin.email,
      DEMO_ACCOUNTS.customer.email,
    ]);
    for (const user of users) {
      roleSchema.parse(user.role);
      expect(user.passwordHash).toMatch(/^\$2[aby]\$10\$/);
    }
    const [adminUser, customerUser] = users;
    expect(adminUser?.customerId).toBeNull();
    expect(customerUser?.customerId).toEqual(expect.any(String));
    expect(await verifyPassword(DEMO_ACCOUNTS.admin.password, adminUser?.passwordHash ?? '')).toBe(
      true,
    );
  });

  it('khách: tên, email hợp lệ và không trùng, số điện thoại di động Việt Nam', async () => {
    const customers = await prisma.customer.findMany();

    for (const customer of customers) {
      customerSchema.parse(customer);
      expect(customer.phone).toMatch(/^0(3[2-9]|5[689]|7[06-9]|8[1-689]|9[0-46-8])\d{7}$/);
    }
    expect(new Set(customers.map((c) => c.email)).size).toBe(50);
  });

  it('sản phẩm: 4–5 nhóm, giá 50k–2tr tròn nghìn, cost 55–75% giá, ngưỡng 5–15', async () => {
    const products = await prisma.product.findMany();
    const categories = new Set(products.map((p) => p.category));

    expect(categories.size).toBeGreaterThanOrEqual(4);
    expect(categories.size).toBeLessThanOrEqual(5);
    for (const p of products) {
      expect(p.price).toBeGreaterThanOrEqual(50_000);
      expect(p.price).toBeLessThanOrEqual(2_000_000);
      expect(p.price % 1000).toBe(0);
      expect(Number.isInteger(p.cost)).toBe(true);
      expect(p.cost / p.price).toBeGreaterThanOrEqual(0.55);
      expect(p.cost / p.price).toBeLessThanOrEqual(0.75);
      expect(p.lowStockThreshold).toBeGreaterThanOrEqual(5);
      expect(p.lowStockThreshold).toBeLessThanOrEqual(15);
    }
  });

  it('có 3–5 sản phẩm dưới ngưỡng tồn kho', async () => {
    const products = await prisma.product.findMany();
    const low = products.filter((p) => p.stock < p.lowStockThreshold);

    expect(low.length).toBeGreaterThanOrEqual(3);
    expect(low.length).toBeLessThanOrEqual(5);
    expect(summaryA.lowStockProducts).toBe(low.length);
  });

  it('đơn: code SP + số tăng dần theo thời gian, total = tổng dòng hàng, 1–4 sản phẩm', async () => {
    const orders = await prisma.order.findMany({
      orderBy: { number: 'asc' },
      include: { items: true },
    });

    orders.forEach((order, i) => {
      expect(order.number).toBe(1001 + i);
      expect(order.code).toBe(`SP${order.number}`);
      const previous = orders[i - 1];
      if (previous)
        expect(order.createdAt.getTime()).toBeGreaterThanOrEqual(previous.createdAt.getTime());
      expect(order.items.length).toBeGreaterThanOrEqual(1);
      expect(order.items.length).toBeLessThanOrEqual(4);
      expect(order.total).toBe(order.items.reduce((sum, item) => sum + item.price * item.qty, 0));
      expect(order.updatedAt.getTime()).toBeGreaterThanOrEqual(order.createdAt.getTime());
      expect(order.updatedAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
    });
  });

  it('profit lưu trên đơn = Σ (price − cost) × qty của items (D-026)', async () => {
    const orders = await prisma.order.findMany({ include: { items: true } });

    for (const order of orders) {
      // Tính lại độc lập với orderProfit() để không kiểm tra hàm bằng chính nó.
      let expected = 0;
      for (const item of order.items) expected += (item.price - item.cost) * item.qty;
      expect(order.profit).toBe(expected);
    }
    expect(orders.every((o) => o.profit > 0)).toBe(true); // seed: cost 55–75% giá nên luôn lãi
  });

  it('dòng hàng lưu snapshot đúng tên/giá/cost của sản phẩm lúc đặt', async () => {
    const items = await prisma.orderItem.findMany({ include: { product: true } });

    for (const item of items) {
      expect([item.name, item.price, item.cost]).toEqual([
        item.product.name,
        item.product.price,
        item.product.cost,
      ]);
    }
  });

  it('đơn trải trong 7 ngày gần nhất, nhiều hơn vào 19–22h giờ Việt Nam', async () => {
    const orders = await prisma.order.findMany({ select: { createdAt: true } });

    for (const { createdAt } of orders) {
      expect(createdAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
      expect(createdAt.getTime()).toBeGreaterThan(NOW.getTime() - 7 * DAY);
    }
    const evening = orders.filter(
      ({ createdAt }) => vnHour(createdAt) >= 19 && vnHour(createdAt) <= 22,
    );
    // 4/24 giờ trong ngày ≈ 17% nếu phân bố đều; seed nghiêng rõ về buổi tối.
    expect(evening.length / orders.length).toBeGreaterThan(0.3);
    const days = new Set(
      orders.map(({ createdAt }) => Math.floor((NOW.getTime() - createdAt.getTime()) / DAY)),
    );
    expect(days.size).toBe(7);
  });

  it('trạng thái hợp lệ, version khớp số lần đổi trạng thái', async () => {
    const orders = await prisma.order.findMany({ select: { status: true, version: true } });
    const expectedVersion: Record<OrderStatus, number[]> = {
      pending: [1],
      confirmed: [2],
      packing: [3],
      shipping: [4],
      delivered: [5],
      cancelled: [2, 3],
    };

    for (const order of orders) {
      const status = orderStatusSchema.parse(order.status);
      expect(expectedVersion[status]).toContain(order.version);
    }
  });

  it('phân bố: đơn cũ phần lớn delivered, khoảng 8% cancelled; 24h gần nhất đủ 4 trạng thái đang xử lý', async () => {
    const orders = await prisma.order.findMany({ select: { status: true, createdAt: true } });
    const old = orders.filter((o) => NOW.getTime() - o.createdAt.getTime() > 2 * DAY);
    const recent = orders.filter((o) => NOW.getTime() - o.createdAt.getTime() <= DAY);
    const cancelled = orders.filter((o) => o.status === 'cancelled').length / orders.length;

    expect(old.filter((o) => o.status === 'delivered').length / old.length).toBeGreaterThan(0.8);
    expect(cancelled).toBeGreaterThan(0.04);
    expect(cancelled).toBeLessThan(0.13);
    const recentStatuses = new Set(recent.map((o) => o.status));
    for (const status of ['pending', 'confirmed', 'packing', 'shipping']) {
      expect(recentStatuses).toContain(status);
    }
  });

  it('khách demo: ≥ 6 đơn ở đủ các trạng thái, hội thoại ≥ 8 tin', async () => {
    const demo = await prisma.customer.findUniqueOrThrow({
      where: { email: DEMO_ACCOUNTS.customer.email },
      include: { orders: true, conversation: { include: { messages: true } } },
    });

    expect(demo.orders.length).toBeGreaterThanOrEqual(6);
    expect(new Set(demo.orders.map((o) => o.status))).toEqual(new Set(ORDER_STATUSES));
    expect(demo.conversation?.messages.length).toBeGreaterThanOrEqual(8);
  });

  it('hội thoại: đúng 3 hội thoại có tin chưa đọc phía admin, bộ đếm khớp tin nhắn', async () => {
    const conversations = await prisma.conversation.findMany({
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });

    expect(conversations.filter((c) => c.unreadByAdmin > 0)).toHaveLength(
      SEED_COUNTS.unreadConversations,
    );
    for (const c of conversations) {
      for (const m of c.messages) roleSchema.parse(m.sender);
      const unreadBy = (sender: string) =>
        c.messages.filter((m) => m.sender === sender && m.readAt === null).length;
      expect(c.unreadByAdmin).toBe(unreadBy('customer'));
      expect(c.unreadByCustomer).toBe(unreadBy('admin'));
      expect(c.lastMessageAt?.getTime()).toBe(c.messages.at(-1)?.createdAt.getTime());
      expect(c.lastMessageAt?.getTime()).toBeLessThanOrEqual(NOW.getTime());
    }
  });
});

describe('statusPath', () => {
  it('đi theo luật chuyển trạng thái của shared-types', () => {
    expect(statusPath('pending')).toEqual(['pending']);
    expect(statusPath('delivered')).toEqual([
      'pending',
      'confirmed',
      'packing',
      'shipping',
      'delivered',
    ]);
    expect(statusPath('cancelled')).toEqual(['pending', 'cancelled']);
    expect(statusPath('cancelled', 'confirmed')).toEqual(['pending', 'confirmed', 'cancelled']);
  });
});
