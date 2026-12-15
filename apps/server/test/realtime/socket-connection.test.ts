import { LIMITS, type UpdateOrderStatusPayload } from '@shoppulse/shared-types';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { DEMO_ACCOUNTS } from '../../prisma/seed.js';
import { signAccessToken } from '../../src/modules/auth/tokens.js';
import { createTestDb, TEST_JWT_SECRET, tokenFor } from '../setup.js';
import {
  barrier,
  createOrder,
  startRealtime,
  syncAck,
  updateStatusAck,
  waitFor,
  waitForDisconnect,
  waitForNew,
  type RealtimeHarness,
} from './harness.js';

const db = createTestDb('socket-connection');
let adminToken = '';
let customerToken = '';
let harness: RealtimeHarness | null = null;

beforeAll(async () => {
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
  customerToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email);
  return () => db.cleanup();
});

afterEach(async () => {
  await harness?.close();
  harness = null;
});

async function start(options?: Parameters<typeof startRealtime>[1]) {
  harness = await startRealtime(db.prisma, options);
  return harness;
}

// ---------- 1. Xác thực handshake ----------

describe('handshake', () => {
  it('không token → connect_error UNAUTHORIZED', async () => {
    const h = await start();

    expect(await h.connectError(undefined)).toBe('UNAUTHORIZED');
  });

  it.each([
    ['chuỗi rác', 'abc.def.ghi'],
    ['rỗng', ''],
  ])('token sai (%s) → UNAUTHORIZED', async (_label, token) => {
    const h = await start();

    expect(await h.connectError(token)).toBe('UNAUTHORIZED');
  });

  it('token ký bằng secret khác → UNAUTHORIZED', async () => {
    const h = await start();
    const forged = await signAccessToken(
      { id: 'x', email: 'admin@shoppulse.dev', role: 'admin', customerId: null },
      { secret: 'secret-khac-'.repeat(4) },
    );

    expect(await h.connectError(forged)).toBe('UNAUTHORIZED');
  });

  it('token hết hạn → UNAUTHORIZED', async () => {
    const h = await start();
    const old = new Date(Date.now() - (LIMITS.ACCESS_TOKEN_TTL_SEC + 60) * 1000);
    const expired = await signAccessToken(
      { id: 'x', email: 'admin@shoppulse.dev', role: 'admin', customerId: null },
      { secret: TEST_JWT_SECRET, clock: () => old },
    );

    expect(await h.connectError(expired)).toBe('UNAUTHORIZED');
  });

  it('token hợp lệ → kết nối được', async () => {
    const h = await start();
    const client = await h.connect(adminToken);

    expect(client.socket.connected).toBe(true);
  });
});

// ---------- Token hết hạn giữa phiên ----------

describe('hết hạn token khi đang kết nối', () => {
  it('server ngắt socket đúng lúc token hết hạn (lý do io server disconnect)', async () => {
    const signedAt = new Date();
    const token = await signAccessToken(
      { id: 'u', email: 'admin@shoppulse.dev', role: 'admin', customerId: null },
      { secret: TEST_JWT_SECRET, clock: () => signedAt },
    );
    const exp = (Math.floor(signedAt.getTime() / 1000) + LIMITS.ACCESS_TOKEN_TTL_SEC) * 1000;
    // Đồng hồ server đứng ở 100 ms trước khi token hết hạn → hẹn giờ 100 ms thật.
    const h = await start({ app: { clock: () => new Date(exp - 100) } });

    const client = await h.connect(token);
    const reason = await waitForDisconnect(client);

    expect(reason).toBe('io server disconnect');
    expect(h.realtime.io.of('/').sockets.size).toBe(0);
  });
});

describe('hẹn giờ hết hạn token chỉ đặt cho socket đã kết nối', () => {
  it('nạp hội thoại lỗi → connect_error INTERNAL, không đặt hẹn giờ; kết nối được → đúng 1 hẹn giờ, huỷ khi ngắt', async () => {
    const h = await start();
    const TOKEN_TIMER_MIN_MS = 10 * 60_000; // access token sống 15 phút
    const setSpy = vi.spyOn(globalThis, 'setTimeout');
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    const tokenTimers = () =>
      setSpy.mock.results
        .filter((_r, i) => Number(setSpy.mock.calls[i]?.[1] ?? 0) >= TOKEN_TIMER_MIN_MS)
        .map((r) => r.value as unknown);
    try {
      const loader = vi
        .spyOn(h.services.chat, 'getOrCreateForCustomer')
        .mockRejectedValueOnce(new Error('db down'));
      expect(await h.connectError(customerToken)).toBe('INTERNAL');
      expect(tokenTimers()).toEqual([]);
      loader.mockRestore();

      const customer = await h.connect(customerToken);
      expect(tokenTimers()).toHaveLength(1);
      const disconnected = waitForDisconnect(customer);
      h.realtime.io.in(customer.socket.id ?? '').disconnectSockets(true);
      await disconnected;
      expect(clearSpy.mock.calls.map((c) => c[0] as unknown)).toContain(tokenTimers()[0]);
    } finally {
      setSpy.mockRestore();
      clearSpy.mockRestore();
    }
  });
});

// ---------- Presence và KPI khi kết nối ----------

describe('presence:admins', () => {
  it('khách nhận trạng thái hiện tại khi kết nối, rồi true/false khi admin vào/ra', async () => {
    const h = await start();
    const customer = await h.connect(customerToken);
    expect((await waitFor(customer, 'presence:admins')).payload).toEqual({ online: false });

    const online = waitForNew(customer, 'presence:admins', (p) => p.online);
    const admin = await h.connect(adminToken);
    await online;

    const offline = waitForNew(customer, 'presence:admins', (p) => !p.online);
    admin.socket.disconnect();
    await offline;

    expect(customer.payloads('presence:admins')).toEqual([
      { online: false },
      { online: true },
      { online: false },
    ]);
  });

  it('admin F5 trong thời gian chờ → server huỷ hẹn giờ offline, khách không nhận presence:admins nào', async () => {
    // Thời gian chờ dài hơn hẳn timeout của test, nên lần kết nối lại luôn nằm trong thời gian chờ
    // dù máy tải nặng tới đâu. Không đo thời gian phía client: chứng minh bằng việc hẹn giờ offline
    // đã bị huỷ. Logic thời gian (đúng 3 giây, tính từ lần ngắt cuối) có unit test với fake timers
    // trong presence.test.ts; test này kiểm tra phần nối dây qua socket thật.
    const OFFLINE_DELAY = 60_000;
    const h = await start({ realtime: { presenceOfflineDelayMs: OFFLINE_DELAY } });
    const customer = await h.connect(customerToken);
    const admin = await h.connect(adminToken);
    await waitFor(customer, 'presence:admins', (p) => p.online);
    const before = customer.payloads('presence:admins').length;

    const setSpy = vi.spyOn(globalThis, 'setTimeout');
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    // Nhận ra hẹn giờ offline qua setTimeout toàn cục với đúng OFFLINE_DELAY; nếu presence chuyển sang đồng hồ inject thì cập nhật test theo.
    const offlineTimers = () =>
      setSpy.mock.results
        .filter((_r, i) => setSpy.mock.calls[i]?.[1] === OFFLINE_DELAY)
        .map((r) => r.value as unknown);
    try {
      // Chờ server xử lý xong `disconnect` (presence đã đặt hẹn giờ), không chỉ phía client.
      const serverSide = h.realtime.io.sockets.sockets.get(admin.socket.id ?? '');
      expect(serverSide).toBeDefined();
      const serverGone = new Promise<void>((resolve) =>
        serverSide?.once('disconnect', () => resolve()),
      );
      admin.socket.disconnect();
      await serverGone;
      expect(offlineTimers()).toHaveLength(1);
      expect(clearSpy.mock.calls.map((c) => c[0] as unknown)).not.toContain(offlineTimers()[0]);

      // Barrier: ack về nghĩa là server đã chạy xong handler kết nối (presence.onConnect).
      await barrier(await h.connect(adminToken));
      expect(clearSpy.mock.calls.map((c) => c[0] as unknown)).toContain(offlineTimers()[0]);
    } finally {
      setSpy.mockRestore();
      clearSpy.mockRestore();
    }

    await barrier(customer);
    expect(customer.payloads('presence:admins').slice(before)).toEqual([]);
  });

  it('admin thứ hai vào/ra không phát lại; chỉ khi admin cuối rời mới offline', async () => {
    const h = await start();
    const customer = await h.connect(customerToken);
    const adminA = await h.connect(adminToken);
    await waitFor(customer, 'presence:admins', (p) => p.online);
    const adminB = await h.connect(adminToken);

    adminB.socket.disconnect();
    await barrier(customer);
    expect(customer.payloads('presence:admins')).toEqual([{ online: false }, { online: true }]);

    const offline = waitForNew(customer, 'presence:admins', (p) => !p.online);
    adminA.socket.disconnect();
    await offline;
  });

  it('khách kết nối khi đã có admin → nhận online: true ngay', async () => {
    const h = await start();
    await h.connect(adminToken);
    const customer = await h.connect(customerToken);

    expect((await waitFor(customer, 'presence:admins')).payload).toEqual({ online: true });
  });

  it('admin không nhận presence (chỉ room customers)', async () => {
    const h = await start();
    const admin = await h.connect(adminToken);
    await h.connect(customerToken);
    await barrier(admin);

    expect(admin.payloads('presence:admins')).toEqual([]);
  });
});

describe('kpi:tick khi admin kết nối', () => {
  it('admin vừa kết nối nhận snapshot KPI hiện tại; khách thì không', async () => {
    const h = await start();
    const admin = await h.connect(adminToken);
    const customer = await h.connect(customerToken);

    const tick = await waitFor(admin, 'kpi:tick');
    expect(tick.payload).toEqual(await h.services.kpi.getSnapshot(new Date(tick.payload.at)));
    await barrier(customer);
    expect(customer.payloads('kpi:tick')).toEqual([]);
  });
});

describe('kpi:tick khi không có admin', () => {
  it('không admin nào kết nối → đổi đơn không tính KPI; admin vào → tick bình thường', async () => {
    const h = await start({ realtime: { kpiThrottleMs: 20 } });
    const getSnapshot = vi.spyOn(h.services.kpi, 'getSnapshot');
    const customerRow = await db.prisma.customer.findFirstOrThrow({ orderBy: { email: 'desc' } });
    const changeOrder = async () => {
      const order = await createOrder(db.prisma, customerRow.id);
      await h.services.orders.updateStatus({
        orderId: order.id,
        to: 'confirmed',
        version: 1,
        actor: { kind: 'system', sender: 'admin' },
      });
    };
    const customer = await h.connect(customerToken);

    await changeOrder();
    await barrier(customer);
    expect(getSnapshot).not.toHaveBeenCalled();

    const admin = await h.connect(adminToken);
    await waitFor(admin, 'kpi:tick'); // snapshot lúc kết nối
    const tick = waitForNew(admin, 'kpi:tick');
    await changeOrder();
    await tick;
    expect(getSnapshot).toHaveBeenCalledTimes(2);
  });
});

// ---------- 10. kpi:tick throttle ----------

describe('kpi:tick throttle', () => {
  it('20 thay đổi đơn liên tiếp → số tick không vượt 1 lần mỗi khoảng throttle', async () => {
    const THROTTLE = 100;
    const h = await start({ realtime: { kpiThrottleMs: THROTTLE } });
    const admin = await h.connect(adminToken);
    await waitFor(admin, 'kpi:tick'); // snapshot lúc kết nối, không tính
    const before = admin.payloads('kpi:tick').length;
    const customer = await db.prisma.customer.findFirstOrThrow({ orderBy: { email: 'desc' } });

    const started = Date.now();
    for (let i = 0; i < 20; i++) {
      const order = await createOrder(db.prisma, customer.id);
      await h.services.orders.updateStatus({
        orderId: order.id,
        to: 'confirmed',
        version: 1,
        actor: { kind: 'system', sender: 'admin' },
      });
    }
    // Chờ tick gộp cuối cùng (≤ 1 khoảng throttle sau thay đổi cuối).
    await new Promise((resolve) => setTimeout(resolve, THROTTLE + 50));
    await barrier(admin);
    const elapsed = Date.now() - started;
    const ticks = admin.payloads('kpi:tick').length - before;

    expect(ticks).toBeGreaterThanOrEqual(1);
    // Lần đầu phát ngay, sau đó tối đa một lần mỗi THROTTLE ms.
    expect(ticks).toBeLessThanOrEqual(1 + Math.ceil(elapsed / THROTTLE));
    expect(ticks).toBeLessThan(20);
  });
});

// ---------- 11. Payload sai schema ----------

describe('payload sai schema', () => {
  it('ack VALIDATION kèm chi tiết, socket vẫn kết nối và dùng tiếp được', async () => {
    const h = await start();
    const admin = await h.connect(adminToken);

    const res = await updateStatusAck(admin, {
      orderId: '',
      to: 'refunded',
      version: 'x',
    } as unknown as UpdateOrderStatusPayload);

    expect(res.ok).toBe(false);
    expect(!res.ok && res.error.code).toBe('VALIDATION');
    expect(!res.ok && Array.isArray(res.error.details)).toBe(true);
    expect(admin.socket.connected).toBe(true);
    const sync = await syncAck(admin, { lastSeq: -1 });
    expect(sync.ok === false && sync.error.code).toBe('VALIDATION');
  });

  it('sự kiện không ack với payload rác, hoặc thiếu ack → bỏ qua, socket không sập', async () => {
    const h = await start();
    const customer = await h.connect(customerToken);

    customer.socket.emit('chat:typing', 'rác' as never);
    customer.socket.emit('chat:read', null as never);
    (customer.socket.emit as (event: string, payload: unknown) => void)('chat:send', {
      text: 'không ack',
    });
    await barrier(customer);

    expect(customer.socket.connected).toBe(true);
  });
});
