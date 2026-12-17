import { productSchema } from '@shoppulse/shared-types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS } from '../../prisma/seed.js';
import { createTestDb, tokenFor, tokenForCustomer } from '../setup.js';
import {
  barrier,
  startRealtime,
  syncAck,
  waitFor,
  type RealtimeHarness,
  type TestClient,
} from './harness.js';

const db = createTestDb('socket-simulator');
let h: RealtimeHarness;
let adminToken = '';
let demoCustomerId = '';
let demoCustomerName = '';
let admin: TestClient;
let otherAdmin: TestClient;
let customer: TestClient;
let otherCustomer: TestClient;

beforeAll(async () => {
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
  const demoCustomer = await db.prisma.customer.findUniqueOrThrow({
    where: { email: DEMO_ACCOUNTS.customer.email },
  });
  demoCustomerId = demoCustomer.id;
  demoCustomerName = demoCustomer.name;
  const otherCustomerId = (
    await db.prisma.customer.findFirstOrThrow({ where: { id: { not: demoCustomerId } } })
  ).id;
  h = await startRealtime(db.prisma);
  admin = await h.connect(adminToken);
  otherAdmin = await h.connect(adminToken);
  customer = await h.connect(await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email));
  otherCustomer = await h.connect(await tokenForCustomer(otherCustomerId));
});

afterAll(async () => {
  await h.close();
  await db.cleanup();
});

describe('order:created (D-035, D-108)', () => {
  it('tới admins và đúng khách sở hữu đơn kèm customerName; khách khác không nhận; sync:since của khách có sự kiện này', async () => {
    const product = await db.prisma.product.findFirstOrThrow({ where: { stock: { gte: 5 } } });
    const lastSeqBefore = customer.lastSeq();

    const { order } = await h.services.orders.createOrder({
      customerId: demoCustomerId,
      items: [{ productId: product.id, qty: 1 }],
    });

    // Payload là OrderListItem: đơn kèm tên khách đọc từ DB (D-108).
    const expected = { ...order, customerName: demoCustomerName };
    expect((await waitFor(admin, 'order:created', (o) => o.id === order.id)).payload).toEqual(
      expected,
    );
    expect((await waitFor(customer, 'order:created', (o) => o.id === order.id)).payload).toEqual(
      expected,
    );
    await barrier(otherCustomer);
    expect(otherCustomer.payloads('order:created')).toEqual([]);

    const sync = await syncAck(customer, { lastSeq: lastSeqBefore });
    expect(sync.ok).toBe(true);
    const events = sync.ok && 'events' in sync.data ? sync.data.events : [];
    expect(
      events.filter((e) => e.event === 'order:created').map((e) => e.envelope.payload),
    ).toEqual([expected]);
  });

  it('sync:since của admin cũng trả order:created kèm customerName (D-108)', async () => {
    const product = await db.prisma.product.findFirstOrThrow({ where: { stock: { gte: 5 } } });
    const since = h.eventLog.currentSeq;

    const { order } = await h.services.orders.createOrder({
      customerId: demoCustomerId,
      items: [{ productId: product.id, qty: 1 }],
    });

    const sync = await syncAck(otherAdmin, { lastSeq: since });
    expect(sync.ok).toBe(true);
    const events = sync.ok && 'events' in sync.data ? sync.data.events : [];
    expect(
      events.filter((e) => e.event === 'order:created').map((e) => e.envelope.payload),
    ).toEqual([{ ...order, customerName: demoCustomerName }]);
  });
});

describe('simulator:mode', () => {
  it('POST /simulator/mode → admin nhận qua socket, khách không; có trong event log (sync:since)', async () => {
    const lastSeqBefore = admin.lastSeq();

    await request(h.app)
      .post('/simulator/mode')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mode: 'normal' })
      .expect(200);

    expect((await waitFor(admin, 'simulator:mode')).payload).toEqual({ mode: 'normal' });
    await barrier(customer);
    expect(customer.payloads('simulator:mode')).toEqual([]);

    const sync = await syncAck(admin, { lastSeq: lastSeqBefore });
    const events = sync.ok && 'events' in sync.data ? sync.data.events : [];
    expect(events.map((e) => e.event)).toContain('simulator:mode');
    await h.simulator.stop();
  });
});

describe('product:updated (D-040)', () => {
  it('burst nạp kho → admin nhận product:updated với stock mới; khách không nhận', async () => {
    const product = await db.prisma.product.update({
      where: { id: (await db.prisma.product.findFirstOrThrow({ orderBy: { sku: 'asc' } })).id },
      data: { stock: 2 },
    });

    expect(await h.services.products.restock(product.id, 200)).toBe(true);

    const { payload } = await waitFor(admin, 'product:updated', (p) => p.id === product.id);
    expect(payload).toEqual(productSchema.parse({ ...product, stock: 200 }));
    await barrier(customer);
    expect(customer.payloads('product:updated')).toEqual([]);
  });

  it('admin sửa ngưỡng qua REST → admin khác nhận; sync:since có sự kiện này', async () => {
    const product = await db.prisma.product.findFirstOrThrow({ orderBy: { sku: 'desc' } });
    const lastSeqBefore = otherAdmin.lastSeq();

    const res = await request(h.app)
      .patch(`/products/${product.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lowStockThreshold: 42 })
      .expect(200);
    const updated = productSchema.parse(res.body);
    expect(updated.lowStockThreshold).toBe(42);

    const { payload } = await waitFor(otherAdmin, 'product:updated', (p) => p.id === product.id);
    expect(payload).toEqual(updated);

    const sync = await syncAck(otherAdmin, { lastSeq: lastSeqBefore });
    const events = sync.ok && 'events' in sync.data ? sync.data.events : [];
    expect(
      events.filter((e) => e.event === 'product:updated').map((e) => e.envelope.payload),
    ).toEqual([updated]);
  });
});
