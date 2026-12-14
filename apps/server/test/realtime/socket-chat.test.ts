import { messageSchema } from '@shoppulse/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS } from '../../prisma/seed.js';
import { createTestDb, tokenFor, tokenForCustomer } from '../setup.js';
import {
  barrier,
  chatSendAck,
  startRealtime,
  syncAck,
  waitFor,
  waitForNew,
  type RealtimeHarness,
  type TestClient,
} from './harness.js';

const db = createTestDb('socket-chat');
let nowMs = Date.now();
let h: RealtimeHarness;
let adminToken = '';
let customerToken = '';
let demoConversationId = '';
let otherConversationId = '';

beforeAll(async () => {
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
  customerToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email);
  const demo = await db.prisma.customer.findUniqueOrThrow({
    where: { email: DEMO_ACCOUNTS.customer.email },
  });
  demoConversationId = (
    await db.prisma.conversation.findUniqueOrThrow({ where: { customerId: demo.id } })
  ).id;
  otherConversationId = (
    await db.prisma.conversation.findFirstOrThrow({ where: { customerId: { not: demo.id } } })
  ).id;
  // Đồng hồ inject được: rate limit tua thời gian thay vì chờ 10 giây thật.
  h = await startRealtime(db.prisma, { app: { clock: () => new Date(nowMs) } });
});

afterAll(async () => {
  await h.close();
  await db.cleanup();
});

let clientSeq = 0;
const send = (
  client: TestClient,
  conversationId: string,
  text: string,
  clientId = `c-${String(++clientSeq)}`,
) => chatSendAck(client, { conversationId, text, clientId });

describe('chat:send', () => {
  it('khách gửi → ack tin đã lưu; admin và tab khác của khách nhận chat:message; khách khác không', async () => {
    const customer = await h.connect(customerToken);
    const customerTab2 = await h.connect(customerToken);
    const admin = await h.connect(adminToken);
    const otherOwner = await db.prisma.conversation.findUniqueOrThrow({
      where: { id: otherConversationId },
    });
    const other = await h.connect(await tokenForCustomer(otherOwner.customerId));

    const ack = await send(customer, demoConversationId, 'Shop ơi, đơn em tới đâu rồi?');

    expect(ack.ok).toBe(true);
    const message = ack.ok ? messageSchema.parse(ack.data) : null;
    expect(message).toMatchObject({
      conversationId: demoConversationId,
      sender: 'customer',
      clientId: `c-${String(clientSeq)}`,
    });
    const matches = (p: { id: string }) => p.id === message?.id;
    expect((await waitFor(admin, 'chat:message', matches)).payload).toEqual(message);
    expect((await waitFor(customerTab2, 'chat:message', matches)).payload).toEqual(message);
    await barrier(other);
    expect(other.payloads('chat:message').some(matches)).toBe(false);
  });

  it('gửi lại cùng clientId → ok: true với đúng tin cũ, không tạo tin mới (D-020)', async () => {
    const customer = await h.connect(customerToken);
    const before = await db.prisma.message.count({ where: { conversationId: demoConversationId } });

    const first = await send(customer, demoConversationId, 'Gửi lại', 'retry-1');
    const second = await send(customer, demoConversationId, 'Gửi lại', 'retry-1');

    expect(second).toEqual(first);
    expect(await db.prisma.message.count({ where: { conversationId: demoConversationId } })).toBe(
      before + 1,
    );
  });

  it('admin gửi vào hội thoại bất kỳ → ok; khách chủ hội thoại nhận', async () => {
    const admin = await h.connect(adminToken);
    const customer = await h.connect(customerToken);

    const ack = await send(admin, demoConversationId, 'Dạ đơn đang giao ạ');

    expect(ack.ok && ack.data.sender).toBe('admin');
    await waitFor(customer, 'chat:message', (p) => ack.ok && p.id === ack.data.id);
  });

  // ---------- 5b ----------

  it('khách gửi vào hội thoại người khác → FORBIDDEN; id không tồn tại cũng FORBIDDEN (không lộ id)', async () => {
    const customer = await h.connect(customerToken);
    const before = await db.prisma.message.count({
      where: { conversationId: otherConversationId },
    });

    const other = await send(customer, otherConversationId, 'xin chào');
    const missing = await send(customer, 'khong-ton-tai', 'xin chào');

    expect(!other.ok && other.error).toMatchObject({ code: 'FORBIDDEN' });
    expect(!missing.ok && missing.error).toEqual(!other.ok && other.error);
    expect(await db.prisma.message.count({ where: { conversationId: otherConversationId } })).toBe(
      before,
    );
  });

  it('tin rỗng hoặc quá 1.000 ký tự → VALIDATION', async () => {
    const customer = await h.connect(customerToken);

    const empty = await send(customer, demoConversationId, '   ');
    const long = await send(customer, demoConversationId, 'a'.repeat(1001));

    expect(!empty.ok && empty.error.code).toBe('VALIDATION');
    expect(!long.ok && long.error.code).toBe('VALIDATION');
  });
});

// ---------- 7. Rate limit ----------

describe('rate limit chat:send', () => {
  it('11 tin trong 10 giây → tin thứ 11 RATE_LIMITED; qua cửa sổ thì gửi lại được', async () => {
    const customer = await h.connect(customerToken);

    const acks = [];
    for (let i = 0; i < 11; i++)
      acks.push(await send(customer, demoConversationId, `tin ${String(i)}`));

    expect(acks.slice(0, 10).every((a) => a.ok)).toBe(true);
    expect(!acks[10]!.ok && acks[10]!.error.code).toBe('RATE_LIMITED');
    expect(customer.socket.connected).toBe(true);

    nowMs += 10_000; // tua đồng hồ server qua cửa sổ 10 giây
    expect((await send(customer, demoConversationId, 'sau 10 giây')).ok).toBe(true);
  });

  it('giới hạn tính riêng từng socket', async () => {
    const tab1 = await h.connect(customerToken);
    const tab2 = await h.connect(customerToken);
    for (let i = 0; i < 10; i++) await send(tab1, demoConversationId, `t1-${String(i)}`);

    expect((await send(tab1, demoConversationId, 'quá')).ok).toBe(false);
    expect((await send(tab2, demoConversationId, 'tab khác')).ok).toBe(true);
  });
});

// ---------- 6. Typing ----------

describe('chat:typing', () => {
  it('khách gõ → admin nhận; người gửi không nhận lại; khách khác không nhận', async () => {
    const customer = await h.connect(customerToken);
    const admin = await h.connect(adminToken);
    const otherOwner = await db.prisma.conversation.findUniqueOrThrow({
      where: { id: otherConversationId },
    });
    const other = await h.connect(await tokenForCustomer(otherOwner.customerId));

    customer.socket.emit('chat:typing', { conversationId: demoConversationId, isTyping: true });

    expect((await waitForNew(admin, 'chat:typing')).payload).toEqual({
      conversationId: demoConversationId,
      sender: 'customer',
      isTyping: true,
    });
    await barrier(customer);
    await barrier(other);
    expect(customer.payloads('chat:typing')).toEqual([]);
    expect(other.payloads('chat:typing')).toEqual([]);
  });

  it('admin gõ → khách nhận; admin gửi và admin khác không nhận (chỉ room hội thoại)', async () => {
    const adminA = await h.connect(adminToken);
    const adminB = await h.connect(adminToken);
    const customer = await h.connect(customerToken);

    adminA.socket.emit('chat:typing', { conversationId: demoConversationId, isTyping: false });

    expect((await waitForNew(customer, 'chat:typing')).payload).toMatchObject({
      sender: 'admin',
      isTyping: false,
    });
    await barrier(adminA);
    await barrier(adminB);
    expect(adminA.payloads('chat:typing')).toEqual([]);
    expect(adminB.payloads('chat:typing')).toEqual([]);
  });

  it('khách gõ vào hội thoại người khác → bỏ qua, không ai nhận', async () => {
    const customer = await h.connect(customerToken);
    const admin = await h.connect(adminToken);

    customer.socket.emit('chat:typing', { conversationId: otherConversationId, isTyping: true });
    await barrier(customer);
    await barrier(admin);

    expect(admin.payloads('chat:typing')).toEqual([]);
  });

  it('typing không vào event log (sync:since không trả lại)', async () => {
    const customer = await h.connect(customerToken);
    const admin = await h.connect(adminToken);
    const since = h.eventLog.currentSeq;

    customer.socket.emit('chat:typing', { conversationId: demoConversationId, isTyping: true });
    await waitForNew(admin, 'chat:typing');
    const res = await syncAck(admin, { lastSeq: since });

    expect(res).toEqual({ ok: true, data: { events: [] } });
  });
});

// ---------- chat:read ----------

describe('chat:read', () => {
  it('khách đọc tin của shop → admin và khách nhận chat:read; gọi lại khi không còn gì → không phát', async () => {
    const admin = await h.connect(adminToken);
    const customer = await h.connect(customerToken);
    await send(admin, demoConversationId, 'Shop nhắn khách');

    const read = waitForNew(admin, 'chat:read');
    customer.socket.emit('chat:read', { conversationId: demoConversationId });

    expect((await read).payload).toMatchObject({
      conversationId: demoConversationId,
      reader: 'customer',
    });
    await waitFor(customer, 'chat:read');
    const conversation = await db.prisma.conversation.findUniqueOrThrow({
      where: { id: demoConversationId },
    });
    expect(conversation.unreadByCustomer).toBe(0);

    const count = admin.payloads('chat:read').length;
    customer.socket.emit('chat:read', { conversationId: demoConversationId });
    await barrier(customer);
    await barrier(admin);
    expect(admin.payloads('chat:read')).toHaveLength(count);
  });

  it('khách đánh dấu đọc hội thoại người khác → bỏ qua, DB không đổi', async () => {
    const customer = await h.connect(customerToken);
    const before = await db.prisma.conversation.findUniqueOrThrow({
      where: { id: otherConversationId },
    });

    customer.socket.emit('chat:read', { conversationId: otherConversationId });
    await barrier(customer);

    expect(
      await db.prisma.conversation.findUniqueOrThrow({ where: { id: otherConversationId } }),
    ).toEqual(before);
  });
});

describe('vào room khi kết nối', () => {
  it('khách chưa có hội thoại → được tạo và vào room hội thoại đó ngay', async () => {
    const fresh = await db.prisma.customer.findFirstOrThrow({ where: { conversation: null } });
    const client = await h.connect(await tokenForCustomer(fresh.id));
    const conversation = await db.prisma.conversation.findUniqueOrThrow({
      where: { customerId: fresh.id },
    });
    const admin = await h.connect(adminToken);

    const ack = await send(admin, conversation.id, 'Chào bạn mới');

    await waitFor(client, 'chat:message', (p) => ack.ok && p.id === ack.data.id);
  });
});
