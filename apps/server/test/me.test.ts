import { ORDER_GROUP_STATUSES } from '@shoppulse/shared-types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS } from '../prisma/seed.js';
import { ME_ORDERS_LIMIT } from '../src/modules/orders/orders.service.js';
import { orderProfit } from '../src/modules/orders/order-profit.js';
import { errorOf } from './http.js';
import { bodyAs, conversationBody, meOrdersBody } from './schemas.js';
import { createTestApp, createTestDb, tokenFor, tokenForCustomer } from './setup.js';

const db = createTestDb('me');
const app = createTestApp(db.prisma);
let customerToken = '';
let adminToken = '';
let demoCustomerId = '';

beforeAll(async () => {
  customerToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email);
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
  demoCustomerId = (
    await db.prisma.customer.findUniqueOrThrow({ where: { email: DEMO_ACCOUNTS.customer.email } })
  ).id;
});

afterAll(async () => {
  await db.cleanup();
});

const get = (path: string, token = customerToken) =>
  request(app).get(path).set('Authorization', `Bearer ${token}`);

describe('GET /me/orders', () => {
  it('chỉ đơn của chính khách, mới nhất trước, không truncated', async () => {
    const body = bodyAs(await get('/me/orders').expect(200), meOrdersBody);
    const expected = await db.prisma.order.count({ where: { customerId: demoCustomerId } });

    expect(body.items).toHaveLength(expected);
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.truncated).toBe(false);
    expect(body.items.every((o) => o.customerId === demoCustomerId)).toBe(true);
    const times = body.items.map((o) => Date.parse(o.createdAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it.each(['processing', 'delivered', 'cancelled'] as const)(
    'group=%s chỉ gồm trạng thái của nhóm',
    async (group) => {
      const body = bodyAs(await get(`/me/orders?group=${group}`).expect(200), meOrdersBody);
      const statuses: readonly string[] = ORDER_GROUP_STATUSES[group];
      const expected = await db.prisma.order.count({
        where: { customerId: demoCustomerId, status: { in: [...statuses] } },
      });

      expect(body.items).toHaveLength(expected);
      expect(body.items.every((o) => statuses.includes(o.status))).toBe(true);
    },
  );

  it('group lạ → 400', async () => {
    const res = await get('/me/orders?group=refunded');

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });

  it(`khách có hơn ${ME_ORDERS_LIMIT} đơn → ${ME_ORDERS_LIMIT} đơn mới nhất và truncated: true`, async () => {
    const customer = await db.prisma.customer.create({
      data: {
        name: 'Khách Nhiều Đơn',
        nameSearch: 'khach nhieu don',
        email: 'nhieu-don@example.com',
        phone: '0900000000',
      },
    });
    const product = await db.prisma.product.findFirstOrThrow();
    const base = Date.parse('2026-10-01T00:00:00.000Z');
    const count = ME_ORDERS_LIMIT + 5;
    for (let i = 0; i < count; i++) {
      const number = 9000 + i;
      await db.prisma.order.create({
        data: {
          number,
          code: `SP${number}`,
          customerId: customer.id,
          total: product.price,
          profit: orderProfit([{ price: product.price, cost: product.cost, qty: 1 }]),
          status: 'delivered',
          createdAt: new Date(base + i * 60_000),
          items: {
            create: [
              {
                productId: product.id,
                name: product.name,
                qty: 1,
                price: product.price,
                cost: product.cost,
              },
            ],
          },
        },
      });
    }

    const body = bodyAs(
      await get('/me/orders', await tokenForCustomer(customer.id)).expect(200),
      meOrdersBody,
    );

    expect(body.truncated).toBe(true);
    expect(body.items).toHaveLength(ME_ORDERS_LIMIT);
    // Mới nhất: đơn thứ 104 (SP9104) đứng đầu; 5 đơn cũ nhất (SP9000–SP9004) bị cắt.
    expect(body.items[0]?.code).toBe(`SP${9000 + count - 1}`);
    expect(body.items.at(-1)?.code).toBe('SP9005');

    // Xoá 5 đơn cũ nhất: còn đúng bằng giới hạn → đủ 100 đơn, không truncated.
    await db.prisma.order.deleteMany({ where: { customerId: customer.id, number: { lt: 9005 } } });
    const exact = bodyAs(
      await get('/me/orders', await tokenForCustomer(customer.id)).expect(200),
      meOrdersBody,
    );
    expect(exact.items).toHaveLength(ME_ORDERS_LIMIT);
    expect(exact.truncated).toBe(false);
  });

  it('admin → 403; không token → 401', async () => {
    expect((await get('/me/orders', adminToken)).status).toBe(403);
    expect((await request(app).get('/me/orders')).status).toBe(401);
  });
});

describe('GET /me/conversation', () => {
  it('khách đã có hội thoại → trả đúng hội thoại đó', async () => {
    const existing = await db.prisma.conversation.findUniqueOrThrow({
      where: { customerId: demoCustomerId },
    });
    const body = bodyAs(await get('/me/conversation').expect(200), conversationBody);

    expect(body.id).toBe(existing.id);
    expect(body.customerId).toBe(demoCustomerId);
  });

  it('khách chưa có → tạo mới; gọi lại (cả song song) vẫn một hội thoại', async () => {
    const customer = await db.prisma.customer.findFirstOrThrow({ where: { conversation: null } });
    const token = await tokenForCustomer(customer.id);

    const responses = await Promise.all([
      get('/me/conversation', token),
      get('/me/conversation', token),
      get('/me/conversation', token),
    ]);
    const ids = responses.map((res) => bodyAs(res, conversationBody).id);

    expect(new Set(ids).size).toBe(1);
    expect(await db.prisma.conversation.count({ where: { customerId: customer.id } })).toBe(1);
    expect(
      bodyAs(responses[0] ?? (await get('/me/conversation', token)), conversationBody),
    ).toMatchObject({
      customerId: customer.id,
      unreadByAdmin: 0,
      unreadByCustomer: 0,
      lastMessageAt: null,
    });
  });

  it('admin → 403', async () => {
    expect((await get('/me/conversation', adminToken)).status).toBe(403);
  });
});
