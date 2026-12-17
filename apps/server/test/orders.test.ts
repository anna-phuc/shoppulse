import { ORDER_SORTS, ROOMS } from '@shoppulse/shared-types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS } from '../prisma/seed.js';
import { systemActor, userActor } from '../src/lib/actor.js';
import { normalizeSearch } from '../src/lib/search.js';
import { DAY_MS, vnDateStart } from '../src/lib/time.js';
import { createOrdersService } from '../src/modules/orders/orders.service.js';
import { orderProfit } from '../src/modules/orders/order-profit.js';
import { errorOf } from './http.js';
import { bodyAs, bulkBody, orderBody, orderDetailBody, ordersPageBody } from './schemas.js';
import { createTestApp, createTestDb, recordingPublisher, tokenFor } from './setup.js';

const db = createTestDb('orders');
const { publisher, events } = recordingPublisher();
const app = createTestApp(db.prisma, { publisher });
let adminToken = '';
let customerToken = '';
let demoCustomerId = '';

beforeAll(async () => {
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
  customerToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email);
  const demo = await db.prisma.customer.findUniqueOrThrow({
    where: { email: DEMO_ACCOUNTS.customer.email },
  });
  demoCustomerId = demo.id;
});

afterAll(async () => {
  await db.cleanup();
});

const asAdmin = (path: string) =>
  request(app).get(path).set('Authorization', `Bearer ${adminToken}`);
const listOrders = async (query: string) =>
  bodyAs(await asAdmin(`/orders?${query}`).expect(200), ordersPageBody);

const patchStatus = (id: string, body: object, token = adminToken) =>
  request(app).patch(`/orders/${id}/status`).set('Authorization', `Bearer ${token}`).send(body);

const VERSION_OF: Record<string, number> = {
  pending: 1,
  confirmed: 2,
  packing: 3,
  shipping: 4,
  delivered: 5,
  cancelled: 2,
};

/**
 * Tạo một đơn mới ở `status` cho mỗi test (seed chỉ có vài đơn pending), số đơn tiếp nối seed.
 * Tạo sau khi chạy các test đọc danh sách (describe "GET /orders" chạy trước) nên không làm lệch total.
 */
async function freshOrder(status: string) {
  const [{ _max }, customer, product] = await Promise.all([
    db.prisma.order.aggregate({ _max: { number: true } }),
    db.prisma.customer.findFirstOrThrow({ where: { id: { not: demoCustomerId } } }),
    db.prisma.product.findFirstOrThrow(),
  ]);
  const number = (_max.number ?? 1000) + 1;
  return db.prisma.order.create({
    data: {
      number,
      code: `SP${number}`,
      customerId: customer.id,
      total: product.price,
      profit: orderProfit([{ price: product.price, cost: product.cost, qty: 1 }]),
      status,
      version: VERSION_OF[status] ?? 1,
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

// ---------- 1. GET /orders: lọc, tìm, sort, phân trang ----------

describe('GET /orders', () => {
  it('lọc nhiều trạng thái', async () => {
    const page = await listOrders('status=pending,shipping&pageSize=100');
    const expected = await db.prisma.order.count({
      where: { status: { in: ['pending', 'shipping'] } },
    });

    expect(page.total).toBe(expected);
    expect(page.total).toBeGreaterThan(0);
    expect(page.items.every((o) => o.status === 'pending' || o.status === 'shipping')).toBe(true);
  });

  it('khoảng ngày theo giờ Việt Nam, gồm cả ngày `to`', async () => {
    const page = await listOrders('from=2026-11-29&to=2026-11-30&pageSize=100');
    const start = vnDateStart('2026-11-29');
    const end = new Date(vnDateStart('2026-11-30').getTime() + DAY_MS);
    const expected = await db.prisma.order.count({ where: { createdAt: { gte: start, lt: end } } });

    expect(page.total).toBe(expected);
    expect(page.total).toBeGreaterThan(0);
    for (const order of page.items) {
      const t = new Date(order.createdAt).getTime();
      expect(t).toBeGreaterThanOrEqual(start.getTime());
      expect(t).toBeLessThan(end.getTime());
    }
  });

  it('`q` tìm theo mã đơn, không phân biệt hoa thường', async () => {
    const page = await listOrders('q=sp1005');

    expect(page.items.map((o) => o.code)).toContain('SP1005');
    expect(
      page.items.every(
        (o) => o.code.includes('SP1005') || normalizeSearch(o.customerName).includes('sp1005'),
      ),
    ).toBe(true);
  });

  it('`q` tìm theo tên khách: viết hoa, không dấu vẫn ra tên có dấu', async () => {
    const customer = await db.prisma.customer.findFirstOrThrow({
      where: { orders: { some: {} }, name: { not: { equals: '' } } },
      orderBy: { email: 'asc' },
    });
    const lastName = customer.name.split(' ').at(-1) ?? customer.name;
    const term = normalizeSearch(lastName).toUpperCase();
    expect(term).not.toBe(lastName); // có dấu hoặc khác hoa thường thì test mới có ý nghĩa

    const page = await listOrders(`q=${encodeURIComponent(term)}&pageSize=100`);
    const expected = await db.prisma.order.count({
      where: {
        OR: [
          { code: { contains: normalizeSearch(lastName) } },
          { customer: { nameSearch: { contains: normalizeSearch(lastName) } } },
        ],
      },
    });

    expect(page.total).toBe(expected);
    expect(page.items.some((o) => o.customerId === customer.id)).toBe(true);
    for (const order of page.items) {
      expect(normalizeSearch(order.customerName)).toContain(normalizeSearch(lastName));
    }
  });

  it.each(['%', '_', 'a%b'])('`q=%s` (ký tự đại diện của LIKE) không khớp gì', async (q) => {
    const page = await listOrders(`q=${encodeURIComponent(q)}`);

    expect(page.total).toBe(0);
    expect(page.items).toEqual([]);
  });

  it('`customerId` chỉ trả đơn của khách đó (D-111)', async () => {
    const [top] = await db.prisma.order.groupBy({
      by: ['customerId'],
      _count: { _all: true },
      orderBy: [{ _count: { customerId: 'desc' } }, { customerId: 'asc' }],
      take: 1,
    });
    if (!top) throw new Error('seed không có đơn');
    expect(top._count._all).toBeGreaterThan(1);

    const page = await listOrders(`customerId=${encodeURIComponent(top.customerId)}&pageSize=100`);

    expect(page.total).toBe(top._count._all);
    expect(page.items).toHaveLength(top._count._all);
    expect(page.items.every((o) => o.customerId === top.customerId)).toBe(true);
  });

  it('`customerId` kết hợp với `status` (AND)', async () => {
    // Khách có đơn ở ít nhất 2 trạng thái, để cả hai bộ lọc đều loại bớt đơn.
    const groups = await db.prisma.order.groupBy({
      by: ['customerId', 'status'],
      _count: { _all: true },
      orderBy: [{ customerId: 'asc' }, { status: 'asc' }],
    });
    const target = groups.find(
      (g) => groups.filter((other) => other.customerId === g.customerId).length > 1,
    );
    if (!target) throw new Error('seed không có khách nào có đơn ở 2 trạng thái');
    const [ofCustomer, ofStatus] = await Promise.all([
      db.prisma.order.count({ where: { customerId: target.customerId } }),
      db.prisma.order.count({ where: { status: target.status } }),
    ]);

    const page = await listOrders(
      `customerId=${encodeURIComponent(target.customerId)}&status=${target.status}&pageSize=100`,
    );

    expect(page.total).toBe(target._count._all);
    expect(page.total).toBeLessThan(ofCustomer);
    expect(page.total).toBeLessThan(ofStatus);
    expect(
      page.items.every((o) => o.customerId === target.customerId && o.status === target.status),
    ).toBe(true);
  });

  it('`customerId` không tồn tại → danh sách rỗng, không lỗi', async () => {
    const page = await listOrders('customerId=khach-khong-ton-tai');

    expect(page).toMatchObject({ items: [], total: 0, page: 1 });
  });

  it.each(ORDER_SORTS)('sort=%s sắp đúng thứ tự trên toàn bộ kết quả', async (sort) => {
    const first = await listOrders(`sort=${sort}&pageSize=100&page=1`);
    const second = await listOrders(`sort=${sort}&pageSize=100&page=2`);
    const all = [...first.items, ...second.items];
    const [field, direction] = sort.split(':') as ['createdAt' | 'total', 'asc' | 'desc'];
    const value = (o: (typeof all)[number]) =>
      field === 'total' ? o.total : new Date(o.createdAt).getTime();

    expect(all).toHaveLength(200);
    for (let i = 1; i < all.length; i++) {
      const prev = all[i - 1];
      const cur = all[i];
      if (!prev || !cur) throw new Error('thiếu phần tử');
      if (direction === 'asc') expect(value(cur)).toBeGreaterThanOrEqual(value(prev));
      else expect(value(cur)).toBeLessThanOrEqual(value(prev));
    }
  });

  it('phân trang: total đúng, các trang không trùng', async () => {
    const p1 = await listOrders('pageSize=50&page=1');
    const p2 = await listOrders('pageSize=50&page=2');

    expect(p1).toMatchObject({ page: 1, pageSize: 50, total: 200 });
    expect(p2.items).toHaveLength(50);
    const ids = new Set([...p1.items, ...p2.items].map((o) => o.id));
    expect(ids.size).toBe(100);
  });

  it('mỗi dòng kèm đúng tên khách', async () => {
    const page = await listOrders('pageSize=10');
    for (const order of page.items) {
      const customer = await db.prisma.customer.findUniqueOrThrow({
        where: { id: order.customerId },
      });
      expect(order.customerName).toBe(customer.name);
    }
  });

  it.each([
    'pageSize=5',
    'pageSize=101',
    'page=0',
    'status=refunded',
    'sort=name:asc',
    'from=2026-12-02&to=2026-12-01',
    `customerId=${'c'.repeat(129)}`,
  ])('%s → 400 VALIDATION', async (query) => {
    const res = await asAdmin(`/orders?${query}`);

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });
});

// ---------- 2. Phân quyền ----------

describe('phân quyền orders', () => {
  it('khách gọi /orders → 403', async () => {
    const res = await request(app).get('/orders').set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe('FORBIDDEN');
  });

  it('khách lọc theo chính customerId của mình vẫn 403 (route chỉ cho admin)', async () => {
    const res = await request(app)
      .get(`/orders?customerId=${encodeURIComponent(demoCustomerId)}`)
      .set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(403);
    expect(errorOf(res).code).toBe('FORBIDDEN');
  });

  it('khách xem đơn của mình → 200 kèm thông tin khách', async () => {
    const own = await db.prisma.order.findFirstOrThrow({ where: { customerId: demoCustomerId } });
    const res = await request(app)
      .get(`/orders/${own.id}`)
      .set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(200);
    const detail = bodyAs(res, orderDetailBody);
    expect(detail.customer.id).toBe(demoCustomerId);
    expect(detail.items.length).toBeGreaterThan(0);
  });

  it('khách xem đơn của khách khác → 404, giống hệt đơn không tồn tại', async () => {
    const other = await db.prisma.order.findFirstOrThrow({
      where: { customerId: { not: demoCustomerId } },
    });
    const res = await request(app)
      .get(`/orders/${other.id}`)
      .set('Authorization', `Bearer ${customerToken}`);
    const missing = await request(app)
      .get('/orders/khong-ton-tai')
      .set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(404);
    expect(errorOf(res)).toEqual(errorOf(missing));
  });

  it('admin xem đơn bất kỳ → 200', async () => {
    const other = await db.prisma.order.findFirstOrThrow({
      where: { customerId: { not: demoCustomerId } },
    });
    const res = await asAdmin(`/orders/${other.id}`);

    expect(res.status).toBe(200);
    expect(bodyAs(res, orderDetailBody).id).toBe(other.id);
  });

  it('khách không được PATCH trạng thái → 403', async () => {
    const order = await freshOrder('pending');
    const res = await patchStatus(
      order.id,
      { to: 'confirmed', version: order.version },
      customerToken,
    );

    expect(res.status).toBe(403);
  });
});

// ---------- 3–4. PATCH /orders/:id/status ----------

describe('PATCH /orders/:id/status', () => {
  it('đúng → 200, version + 1, DB cập nhật, phát order:updated tới admins và khách', async () => {
    const order = await freshOrder('pending');
    events.length = 0;
    const res = await patchStatus(order.id, { to: 'confirmed', version: order.version });

    expect(res.status).toBe(200);
    const updated = bodyAs(res, orderBody);
    expect(updated).toMatchObject({
      id: order.id,
      status: 'confirmed',
      version: order.version + 1,
    });
    expect(await db.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: 'confirmed',
      version: order.version + 1,
    });
    expect(events).toEqual([
      {
        event: 'order:updated',
        rooms: [ROOMS.admins, ROOMS.customer(order.customerId)],
        payload: updated,
      },
    ]);
  });

  it('version cũ → 409 CONFLICT kèm đơn hiện tại, không phát sự kiện', async () => {
    const order = await freshOrder('pending');
    await patchStatus(order.id, { to: 'confirmed', version: order.version }).expect(200);
    events.length = 0;

    const res = await patchStatus(order.id, { to: 'cancelled', version: order.version });

    expect(res.status).toBe(409);
    const error = errorOf(res);
    expect(error.code).toBe('CONFLICT');
    const current = orderBody.parse((error.details as { current: unknown }).current);
    expect(current).toMatchObject({
      id: order.id,
      status: 'confirmed',
      version: order.version + 1,
    });
    expect(events).toEqual([]);
  });

  it('delivered → pending → 422 INVALID_TRANSITION, DB không đổi', async () => {
    const order = await freshOrder('delivered');
    const res = await patchStatus(order.id, { to: 'pending', version: order.version });

    expect(res.status).toBe(422);
    expect(errorOf(res).code).toBe('INVALID_TRANSITION');
    expect(await db.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: 'delivered',
      version: order.version,
    });
  });

  it('nhảy cóc pending → shipping → 422', async () => {
    const order = await freshOrder('pending');
    const res = await patchStatus(order.id, { to: 'shipping', version: order.version });

    expect(res.status).toBe(422);
  });

  it('đơn không tồn tại → 404', async () => {
    const res = await patchStatus('khong-ton-tai', { to: 'confirmed', version: 1 });

    expect(res.status).toBe(404);
  });

  it.each([
    ['thiếu version', { to: 'confirmed' }],
    ['trạng thái lạ', { to: 'refunded', version: 1 }],
    ['version là chuỗi', { to: 'confirmed', version: '1' }],
  ])('body sai (%s) → 400', async (_label, body) => {
    const order = await freshOrder('pending');
    const res = await patchStatus(order.id, body);

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });

  it('POST /orders/:id/status không tồn tại', async () => {
    const order = await freshOrder('pending');
    const res = await request(app)
      .post(`/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ to: 'confirmed', version: order.version });

    expect(res.status).toBe(404);
  });

  it('hai PATCH đồng thời cùng version → đúng một 200, một 409', async () => {
    const order = await freshOrder('pending');
    const results = await Promise.all([
      patchStatus(order.id, { to: 'confirmed', version: order.version }),
      patchStatus(order.id, { to: 'cancelled', version: order.version }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const row = await db.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.version).toBe(order.version + 1);
  });

  it('service: hai lời gọi song song cùng version → một thành công, một CONFLICT', async () => {
    const service = createOrdersService({
      prisma: db.prisma,
      publisher: recordingPublisher().publisher,
    });
    const admin = await db.prisma.user.findUniqueOrThrow({
      where: { email: DEMO_ACCOUNTS.admin.email },
    });
    const actor = userActor({ id: admin.id, email: admin.email, role: 'admin', customerId: null });
    const order = await freshOrder('confirmed');

    const results = await Promise.allSettled([
      service.updateStatus({ orderId: order.id, to: 'packing', version: order.version, actor }),
      service.updateStatus({ orderId: order.id, to: 'cancelled', version: order.version, actor }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected');
    expect(rejected?.reason).toMatchObject({ status: 409, code: 'CONFLICT' });
  });
});

describe('orders.service.updateStatus phân quyền (dùng chung cho socket ở T05)', () => {
  it('actor là khách → 403 FORBIDDEN, DB không đổi', async () => {
    const service = createOrdersService({
      prisma: db.prisma,
      publisher: recordingPublisher().publisher,
    });
    const order = await freshOrder('pending');
    const actor = userActor({
      id: 'u-khach',
      email: 'khach-test@example.com',
      role: 'customer',
      customerId: order.customerId,
    });

    await expect(
      service.updateStatus({ orderId: order.id, to: 'cancelled', version: order.version, actor }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect((await db.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
      'pending',
    );
  });

  it('system actor (simulator) được đổi trạng thái', async () => {
    const service = createOrdersService({
      prisma: db.prisma,
      publisher: recordingPublisher().publisher,
    });
    const order = await freshOrder('pending');

    const updated = await service.updateStatus({
      orderId: order.id,
      to: 'confirmed',
      version: order.version,
      actor: systemActor(),
    });

    expect(updated.status).toBe('confirmed');
  });
});

// ---------- 5. Bulk ----------

describe('POST /orders/bulk-status', () => {
  const bulk = (body: object, token = adminToken) =>
    request(app).post('/orders/bulk-status').set('Authorization', `Bearer ${token}`).send(body);

  it('3 đơn hợp lệ + 1 sai version → 3 ok, 1 CONFLICT; đơn lỗi không chặn đơn khác', async () => {
    const orders = [
      await freshOrder('pending'),
      await freshOrder('pending'),
      await freshOrder('pending'),
      await freshOrder('pending'),
    ];
    const items = orders.map((o, i) => ({
      id: o.id,
      version: i === 1 ? o.version + 5 : o.version,
    }));

    const res = await bulk({ items, to: 'confirmed' });

    expect(res.status).toBe(200);
    const { results } = bodyAs(res, bulkBody);
    expect(results.map((r) => r.id)).toEqual(orders.map((o) => o.id));
    expect(results.map((r) => r.ok)).toEqual([true, false, true, true]);
    const failed = results[1];
    expect(failed?.ok === false && failed.error.code).toBe('CONFLICT');

    const rows = await db.prisma.order.findMany({ where: { id: { in: orders.map((o) => o.id) } } });
    const statusOf = (id: string) => rows.find((r) => r.id === id)?.status;
    expect(orders.map((o) => statusOf(o.id))).toEqual([
      'confirmed',
      'pending',
      'confirmed',
      'confirmed',
    ]);
  });

  it('trả đúng mã lỗi từng đơn: không tồn tại, chuyển sai', async () => {
    const ok = await freshOrder('pending');
    const delivered = await freshOrder('delivered');
    const res = await bulk({
      items: [
        { id: ok.id, version: ok.version },
        { id: 'khong-ton-tai', version: 1 },
        { id: delivered.id, version: delivered.version },
      ],
      to: 'confirmed',
    });

    const codes = bodyAs(res, bulkBody).results.map((r) => (r.ok ? 'OK' : r.error.code));
    expect(codes).toEqual(['OK', 'NOT_FOUND', 'INVALID_TRANSITION']);
  });

  it.each([
    [
      '51 đơn',
      {
        items: Array.from({ length: 51 }, (_, i) => ({ id: `o${i}`, version: 1 })),
        to: 'confirmed',
      },
    ],
    [
      'id trùng',
      {
        items: [
          { id: 'a', version: 1 },
          { id: 'a', version: 1 },
        ],
        to: 'confirmed',
      },
    ],
    ['rỗng', { items: [], to: 'confirmed' }],
  ])('%s → 400', async (_label, body) => {
    const res = await bulk(body);

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION');
  });

  it('khách → 403', async () => {
    const res = await bulk({ items: [{ id: 'a', version: 1 }], to: 'confirmed' }, customerToken);

    expect(res.status).toBe(403);
  });
});
