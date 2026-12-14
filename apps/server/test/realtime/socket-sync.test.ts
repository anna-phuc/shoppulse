import type { SyncSinceResult } from '@shoppulse/shared-types';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS } from '../../prisma/seed.js';
import { systemActor } from '../../src/lib/actor.js';
import { createTestDb, tokenFor, tokenForCustomer } from '../setup.js';
import {
  createOrder,
  startRealtime,
  syncAck,
  waitFor,
  type RealtimeHarness,
  type TestClient,
} from './harness.js';

const db = createTestDb('socket-sync');
let adminToken = '';
let customerToken = '';
let demoCustomerId = '';
let otherCustomerId = '';
const harnesses: RealtimeHarness[] = [];

beforeAll(async () => {
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
  customerToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email);
  demoCustomerId = (
    await db.prisma.customer.findUniqueOrThrow({ where: { email: DEMO_ACCOUNTS.customer.email } })
  ).id;
  otherCustomerId = (
    await db.prisma.customer.findFirstOrThrow({ where: { id: { not: demoCustomerId } } })
  ).id;
  return () => db.cleanup();
});

afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.close();
});

async function start(options?: Parameters<typeof startRealtime>[1]) {
  const h = await startRealtime(db.prisma, options);
  harnesses.push(h);
  return h;
}

async function sync(client: TestClient, lastSeq: number): Promise<SyncSinceResult> {
  const res = await syncAck(client, { lastSeq });
  if (!res.ok) throw new Error(`sync:since lỗi ${res.error.code}`);
  return res.data;
}

/** Đổi trạng thái một đơn mới của khách (phát đúng một order:updated). */
async function bump(h: RealtimeHarness, customerId: string) {
  const order = await createOrder(db.prisma, customerId);
  return h.services.orders.updateStatus({
    orderId: order.id,
    to: 'confirmed',
    version: 1,
    actor: systemActor('admin'),
  });
}

// ---------- 8. Mất kết nối rồi bù ----------

describe('sync:since sau khi mất kết nối', () => {
  it('lỡ 5 sự kiện → nhận đủ 5, đúng thứ tự seq, không lẫn sự kiện của khách khác', async () => {
    const h = await start();
    const first = await h.connect(customerToken);
    await waitFor(first, 'presence:admins'); // sự kiện lúc kết nối
    const lastSeq = first.lastSeq();
    first.socket.disconnect();

    const mine: string[] = [];
    for (let i = 0; i < 5; i++) {
      mine.push((await bump(h, demoCustomerId)).id);
      await bump(h, otherCustomerId); // xen kẽ sự kiện của khách khác
    }

    const again = await h.connect(customerToken);
    const result = await sync(again, lastSeq);

    expect('events' in result).toBe(true);
    const events = 'events' in result ? result.events : [];
    expect(events.map((e) => e.event)).toEqual(Array<string>(5).fill('order:updated'));
    expect(events.map((e) => (e.envelope.payload as { id: string }).id)).toEqual(mine);
    const seqs = events.map((e) => e.envelope.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(seqs.every((seq) => seq > lastSeq)).toBe(true);
    expect(
      events.every(
        (e) => (e.envelope.payload as { customerId: string }).customerId === demoCustomerId,
      ),
    ).toBe(true);
  });

  it('admin thấy sự kiện của mọi khách; khách khác chỉ thấy của mình', async () => {
    const h = await start();
    const admin = await h.connect(adminToken);
    const other = await h.connect(await tokenForCustomer(otherCustomerId));
    const since = h.eventLog.currentSeq;
    await bump(h, demoCustomerId);
    await bump(h, otherCustomerId);

    const forAdmin = await sync(admin, since);
    const forOther = await sync(other, since);

    expect('events' in forAdmin && forAdmin.events).toHaveLength(2);
    expect(
      'events' in forOther &&
        forOther.events.map((e) => (e.envelope.payload as { customerId: string }).customerId),
    ).toEqual([otherCustomerId]);
  });

  it('chat:message của hội thoại người khác không lọt qua sync', async () => {
    const h = await start();
    const customer = await h.connect(customerToken);
    const since = h.eventLog.currentSeq;
    const otherConversation = await h.services.chat.getOrCreateForCustomer(otherCustomerId);
    await h.services.chat.createMessage({
      conversationId: otherConversation.id,
      text: 'bí mật của khách khác',
      clientId: null,
      actor: systemActor('customer'),
    });

    expect(await sync(customer, since)).toEqual({ events: [] });
  });
});

// ---------- 9. Buffer xoay vòng ----------

describe('lastSeq quá cũ', () => {
  it('buffer đã đẩy sự kiện client chưa thấy ra ngoài → { resync: true }', async () => {
    const h = await start({ app: { realtime: { bufferSize: 3 } } });
    const customer = await h.connect(customerToken);
    await waitFor(customer, 'presence:admins');
    const lastSeq = customer.lastSeq();
    customer.socket.disconnect();
    for (let i = 0; i < 5; i++) await bump(h, demoCustomerId);

    const again = await h.connect(customerToken);

    expect(await sync(again, lastSeq)).toEqual({ resync: true });
  });

  it('còn đủ trong buffer → không resync', async () => {
    const h = await start({ app: { realtime: { bufferSize: 3 } } });
    const customer = await h.connect(customerToken);
    for (let i = 0; i < 5; i++) await bump(h, demoCustomerId);
    const since = h.eventLog.currentSeq;
    await bump(h, demoCustomerId);

    const result = await sync(customer, since);

    expect('events' in result && result.events).toHaveLength(1);
  });
});

// ---------- 9b. Server khởi động lại ----------

describe('server khởi động lại', () => {
  it('seq mới lớn hơn mọi seq cũ; sync:since với lastSeq của lần chạy trước → resync', async () => {
    const t0 = Date.now();
    const first = await start({ app: { clock: () => new Date(t0) } });
    const before = await first.connect(customerToken);
    await bump(first, demoCustomerId);
    await waitFor(before, 'order:updated');
    const oldLastSeq = before.lastSeq();
    await first.close();
    harnesses.splice(harnesses.indexOf(first), 1);

    // Lần chạy mới 60 giây sau (đồng hồ giả), cùng DB.
    const second = await start({ app: { clock: () => new Date(t0 + 60_000) } });
    const after = await second.connect(customerToken);
    await bump(second, demoCustomerId);
    const fresh = await waitFor(after, 'order:updated');

    expect(second.eventLog.startSeq).toBe(t0 + 60_000);
    expect(fresh.seq).toBeGreaterThan(oldLastSeq);
    expect(await sync(after, oldLastSeq)).toEqual({ resync: true });
  });
});
