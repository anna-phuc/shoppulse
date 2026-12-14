import { orderSchema } from '@shoppulse/shared-types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS } from '../../prisma/seed.js';
import { createTestDb, tokenFor, tokenForCustomer } from '../setup.js';
import {
  barrier,
  createOrder,
  startRealtime,
  updateStatusAck,
  waitFor,
  type RealtimeHarness,
  type TestClient,
} from './harness.js';

const db = createTestDb('socket-orders');
let h: RealtimeHarness;
let adminToken = '';
let demoCustomerId = '';
let otherCustomerId = '';
let adminA: TestClient;
let adminB: TestClient;
let customer: TestClient;
let otherCustomer: TestClient;

beforeAll(async () => {
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
  demoCustomerId = (
    await db.prisma.customer.findUniqueOrThrow({ where: { email: DEMO_ACCOUNTS.customer.email } })
  ).id;
  otherCustomerId = (
    await db.prisma.customer.findFirstOrThrow({ where: { id: { not: demoCustomerId } } })
  ).id;
  h = await startRealtime(db.prisma);
  adminA = await h.connect(adminToken);
  adminB = await h.connect(adminToken);
  customer = await h.connect(await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email));
  otherCustomer = await h.connect(await tokenForCustomer(otherCustomerId));
});

afterAll(async () => {
  await h.close();
  await db.cleanup();
});

const updateStatus = updateStatusAck;

// ---------- 2. Đổi trạng thái qua socket ----------

describe('order:updateStatus', () => {
  it('admin đổi → ack ok; admin khác và đúng khách nhận order:updated; khách khác không nhận', async () => {
    const order = await createOrder(db.prisma, demoCustomerId);

    const ack = await updateStatus(adminA, { orderId: order.id, to: 'confirmed', version: 1 });

    expect(ack.ok).toBe(true);
    const updated = ack.ok ? orderSchema.parse(ack.data) : null;
    expect(updated).toMatchObject({ id: order.id, status: 'confirmed', version: 2 });
    const matches = (p: { id: string; version: number }) => p.id === order.id && p.version === 2;
    expect((await waitFor(adminB, 'order:updated', matches)).payload).toEqual(updated);
    expect((await waitFor(customer, 'order:updated', matches)).payload).toEqual(updated);
    await barrier(otherCustomer);
    expect(otherCustomer.payloads('order:updated').some((p) => p.id === order.id)).toBe(false);
  });

  it('envelope có seq tăng dần và ts ISO', async () => {
    const order = await createOrder(db.prisma, demoCustomerId);
    await updateStatus(adminA, { orderId: order.id, to: 'confirmed', version: 1 });
    await updateStatus(adminA, { orderId: order.id, to: 'packing', version: 2 });
    const envelopes = [
      await waitFor(adminB, 'order:updated', (p) => p.id === order.id && p.version === 2),
      await waitFor(adminB, 'order:updated', (p) => p.id === order.id && p.version === 3),
    ];

    expect(envelopes[1]!.seq).toBeGreaterThan(envelopes[0]!.seq);
    expect(new Date(envelopes[0]!.ts).toISOString()).toBe(envelopes[0]!.ts);
  });

  // ---------- 3. REST PATCH cũng phát qua socket ----------

  it('PATCH REST cũng phát order:updated tới admin và đúng khách (dùng chung service)', async () => {
    const order = await createOrder(db.prisma, demoCustomerId);

    const res = await request(h.app)
      .patch(`/orders/${order.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ to: 'confirmed', version: 1 });

    expect(res.status).toBe(200);
    const fromRest = orderSchema.parse(res.body);
    const matches = (p: { id: string }) => p.id === order.id;
    expect((await waitFor(adminA, 'order:updated', matches)).payload).toEqual(fromRest);
    expect((await waitFor(customer, 'order:updated', matches)).payload).toEqual(fromRest);
    await barrier(otherCustomer);
    expect(otherCustomer.payloads('order:updated').some(matches)).toBe(false);
  });

  // ---------- 4. Hai admin cùng version ----------

  it('hai admin gửi cùng version cùng lúc → đúng một ok, một CONFLICT kèm đơn hiện tại', async () => {
    const order = await createOrder(db.prisma, demoCustomerId);

    const acks = await Promise.all([
      updateStatus(adminA, { orderId: order.id, to: 'confirmed', version: 1 }),
      updateStatus(adminB, { orderId: order.id, to: 'cancelled', version: 1 }),
    ]);

    expect(acks.filter((a) => a.ok)).toHaveLength(1);
    const failed = acks.find((a) => !a.ok);
    expect(failed && !failed.ok && failed.error.code).toBe('CONFLICT');
    expect(failed && !failed.ok && failed.error.details).toMatchObject({
      current: { id: order.id, version: 2 },
    });
  });

  it('chuyển sai luật → INVALID_TRANSITION; đơn không tồn tại → NOT_FOUND', async () => {
    const order = await createOrder(db.prisma, demoCustomerId, 'pending');

    const invalid = await updateStatus(adminA, { orderId: order.id, to: 'delivered', version: 1 });
    const missing = await updateStatus(adminA, {
      orderId: 'khong-ton-tai',
      to: 'confirmed',
      version: 1,
    });

    expect(!invalid.ok && invalid.error.code).toBe('INVALID_TRANSITION');
    expect(!missing.ok && missing.error.code).toBe('NOT_FOUND');
  });

  // ---------- 5a. Khách không được đổi trạng thái ----------

  it('khách gửi order:updateStatus → FORBIDDEN, đơn không đổi', async () => {
    const order = await createOrder(db.prisma, demoCustomerId);

    const ack = await updateStatus(customer, { orderId: order.id, to: 'cancelled', version: 1 });

    expect(!ack.ok && ack.error.code).toBe('FORBIDDEN');
    expect((await db.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
      'pending',
    );
  });
});
