import { ROOMS } from '@shoppulse/shared-types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS, SEED_COUNTS } from '../prisma/seed.js';
import { systemActor, userActor, type Actor } from '../src/lib/actor.js';
import { createChatService, PREVIEW_LENGTH } from '../src/modules/chat/chat.service.js';
import { errorOf } from './http.js';
import { bodyAs, conversationsBody, messagesPageBody } from './schemas.js';
import {
  createTestApp,
  createTestDb,
  recordingPublisher,
  tokenFor,
  tokenForCustomer,
} from './setup.js';

const db = createTestDb('chat');
const app = createTestApp(db.prisma);
let adminToken = '';
let customerToken = '';
let adminActor: Actor;
let demoCustomerId = '';

beforeAll(async () => {
  adminToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.admin.email);
  customerToken = await tokenFor(db.prisma, DEMO_ACCOUNTS.customer.email);
  const admin = await db.prisma.user.findUniqueOrThrow({
    where: { email: DEMO_ACCOUNTS.admin.email },
  });
  adminActor = userActor({ id: admin.id, email: admin.email, role: 'admin', customerId: null });
  demoCustomerId = (
    await db.prisma.customer.findUniqueOrThrow({ where: { email: DEMO_ACCOUNTS.customer.email } })
  ).id;
});

afterAll(async () => {
  await db.cleanup();
});

const customerActor = (customerId: string): Actor =>
  userActor({
    id: `u-${customerId}`,
    email: 'khach-test@example.com',
    role: 'customer',
    customerId,
  });

/** Khách chưa có hội thoại nào, mỗi lần gọi một khách khác. */
const usedCustomers = new Set<string>();
async function customerWithoutConversation() {
  const customer = await db.prisma.customer.findFirstOrThrow({
    where: { conversation: null, id: { notIn: [...usedCustomers] } },
    orderBy: { email: 'asc' },
  });
  usedCustomers.add(customer.id);
  return customer;
}

function newService(clock?: () => Date) {
  const recorder = recordingPublisher();
  const service = createChatService({
    prisma: db.prisma,
    publisher: recorder.publisher,
    ...(clock ? { clock } : {}),
  });
  return { service, events: recorder.events };
}

// ---------- chat.service (để T05 chỉ cần test lớp socket) ----------

describe('chat.service', () => {
  it('createMessage: lưu tin, tăng unread phía admin, cập nhật lastMessageAt, phát chat:message', async () => {
    const now = new Date('2026-12-13T08:00:00.000Z');
    const { service, events } = newService(() => now);
    const customer = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(customer.id);

    const { message, created } = await service.createMessage({
      conversationId: conversation.id,
      text: '  Shop ơi, đơn của em đâu rồi?  ',
      clientId: 'c-1',
      actor: customerActor(customer.id),
    });

    expect(created).toBe(true);
    expect(message).toMatchObject({
      conversationId: conversation.id,
      sender: 'customer',
      text: 'Shop ơi, đơn của em đâu rồi?',
      clientId: 'c-1',
      createdAt: now.toISOString(),
      readAt: null,
    });
    expect(
      await db.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } }),
    ).toMatchObject({
      unreadByAdmin: 1,
      unreadByCustomer: 0,
      lastMessageAt: now,
    });
    expect(events).toEqual([
      {
        event: 'chat:message',
        rooms: [ROOMS.conversation(conversation.id), ROOMS.admins],
        payload: message,
      },
    ]);
  });

  it('admin trả lời → tăng unread phía khách, không đổi unread phía admin', async () => {
    const { service } = newService();
    const customer = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(customer.id);
    await service.createMessage({
      conversationId: conversation.id,
      text: 'Hỏi',
      clientId: 'a',
      actor: customerActor(customer.id),
    });

    const { message } = await service.createMessage({
      conversationId: conversation.id,
      text: 'Dạ shop kiểm tra ngay',
      clientId: 'b',
      actor: adminActor,
    });

    expect(message.sender).toBe('admin');
    expect(
      await db.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } }),
    ).toMatchObject({
      unreadByAdmin: 1,
      unreadByCustomer: 1,
    });
  });

  it('trùng clientId → trả lại tin cũ (created: false), không tạo thêm, không tăng unread, không phát lại', async () => {
    const { service, events } = newService();
    const customer = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(customer.id);
    const input = {
      conversationId: conversation.id,
      text: 'Xin chào',
      clientId: 'dup-1',
      actor: customerActor(customer.id),
    };

    const first = await service.createMessage(input);
    const second = await service.createMessage({ ...input, text: 'Nội dung khác cũng bỏ qua' });

    expect(second).toEqual({ message: first.message, created: false });
    expect(await db.prisma.message.count({ where: { conversationId: conversation.id } })).toBe(1);
    expect(
      (await db.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } }))
        .unreadByAdmin,
    ).toBe(1);
    expect(events.filter((e) => e.event === 'chat:message')).toHaveLength(1);
  });

  it('trùng clientId gửi song song → vẫn chỉ một tin, unread chỉ tăng 1', async () => {
    const { service } = newService();
    const customer = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(customer.id);
    const input = {
      conversationId: conversation.id,
      text: 'Gửi 2 lần',
      clientId: 'race-1',
      actor: customerActor(customer.id),
    };

    const results = await Promise.all([
      service.createMessage(input),
      service.createMessage(input),
      service.createMessage(input),
    ]);

    expect(new Set(results.map((r) => r.message.id)).size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await db.prisma.message.count({ where: { conversationId: conversation.id } })).toBe(1);
    expect(
      (await db.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } }))
        .unreadByAdmin,
    ).toBe(1);
  });

  it('cùng clientId ở hai hội thoại khác nhau là hai tin khác nhau', async () => {
    const { service } = newService();
    const a = await customerWithoutConversation();
    const b = await customerWithoutConversation();
    const ca = await service.getOrCreateForCustomer(a.id);
    const cb = await service.getOrCreateForCustomer(b.id);

    const ma = await service.createMessage({
      conversationId: ca.id,
      text: 'x',
      clientId: 'same',
      actor: customerActor(a.id),
    });
    const mb = await service.createMessage({
      conversationId: cb.id,
      text: 'x',
      clientId: 'same',
      actor: customerActor(b.id),
    });

    expect(mb.created).toBe(true);
    expect(mb.message.id).not.toBe(ma.message.id);
  });

  it('khách gửi vào hội thoại người khác → 404; nội dung rỗng → lỗi Zod', async () => {
    const { service } = newService();
    const owner = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(owner.id);

    await expect(
      service.createMessage({
        conversationId: conversation.id,
        text: 'hi',
        clientId: 'x',
        actor: customerActor(demoCustomerId),
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      service.createMessage({
        conversationId: conversation.id,
        text: '   ',
        clientId: 'y',
        actor: customerActor(owner.id),
      }),
    ).rejects.toThrow();
    expect(await db.prisma.message.count({ where: { conversationId: conversation.id } })).toBe(0);
  });

  it('system actor (simulator) gửi được vào mọi hội thoại, clientId null không chống trùng', async () => {
    const { service } = newService();
    const customer = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(customer.id);

    await service.createMessage({
      conversationId: conversation.id,
      text: 'a',
      clientId: null,
      actor: systemActor('customer'),
    });
    await service.createMessage({
      conversationId: conversation.id,
      text: 'a',
      clientId: null,
      actor: systemActor('customer'),
    });

    expect(await db.prisma.message.count({ where: { conversationId: conversation.id } })).toBe(2);
  });

  it('markRead: đánh dấu tin phía bên kia, unread người đọc về 0, phát chat:read', async () => {
    const readTime = new Date('2026-12-13T09:00:00.000Z');
    const { service, events } = newService(() => readTime);
    const customer = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(customer.id);
    await service.createMessage({
      conversationId: conversation.id,
      text: '1',
      clientId: '1',
      actor: customerActor(customer.id),
    });
    await service.createMessage({
      conversationId: conversation.id,
      text: '2',
      clientId: '2',
      actor: customerActor(customer.id),
    });
    await service.createMessage({
      conversationId: conversation.id,
      text: 'trả lời',
      clientId: '3',
      actor: adminActor,
    });
    events.length = 0;

    const result = await service.markRead({ conversationId: conversation.id, actor: adminActor });

    expect(result).toEqual({ readAt: readTime.toISOString(), updated: 2 });
    const messages = await db.prisma.message.findMany({
      where: { conversationId: conversation.id },
    });
    expect(
      messages
        .filter((m) => m.sender === 'customer')
        .every((m) => m.readAt?.getTime() === readTime.getTime()),
    ).toBe(true);
    expect(messages.find((m) => m.sender === 'admin')?.readAt).toBeNull(); // tin của chính admin không bị đánh dấu
    expect(
      await db.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } }),
    ).toMatchObject({
      unreadByAdmin: 0,
      unreadByCustomer: 1,
    });
    expect(events).toEqual([
      {
        event: 'chat:read',
        rooms: [ROOMS.conversation(conversation.id), ROOMS.admins],
        payload: {
          conversationId: conversation.id,
          reader: 'admin',
          readAt: readTime.toISOString(),
        },
      },
    ]);
  });

  it('markRead lần hai không đổi readAt của tin đã đọc', async () => {
    let now = new Date('2026-12-13T09:00:00.000Z');
    const { service } = newService(() => now);
    const customer = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(customer.id);
    await service.createMessage({
      conversationId: conversation.id,
      text: '1',
      clientId: '1',
      actor: customerActor(customer.id),
    });
    await service.markRead({ conversationId: conversation.id, actor: adminActor });

    now = new Date('2026-12-13T10:00:00.000Z');
    const second = await service.markRead({ conversationId: conversation.id, actor: adminActor });

    expect(second.updated).toBe(0);
    const message = await db.prisma.message.findFirstOrThrow({
      where: { conversationId: conversation.id },
    });
    expect(message.readAt?.toISOString()).toBe('2026-12-13T09:00:00.000Z');
  });

  it('markRead lần hai (không còn gì để đánh dấu) → không ghi conversation, không phát chat:read', async () => {
    const { service, events } = newService();
    const customer = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(customer.id);
    await service.createMessage({
      conversationId: conversation.id,
      text: '1',
      clientId: '1',
      actor: customerActor(customer.id),
    });
    await service.markRead({ conversationId: conversation.id, actor: adminActor });
    const before = await db.prisma.conversation.findUniqueOrThrow({
      where: { id: conversation.id },
    });
    events.length = 0;

    const second = await service.markRead({ conversationId: conversation.id, actor: adminActor });

    expect(second.updated).toBe(0);
    expect(events).toEqual([]);
    expect(
      await db.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } }),
    ).toEqual(before);
  });

  it('không có tin mới nhưng bộ đếm unread còn lệch > 0 → vẫn đưa về 0 và phát chat:read', async () => {
    const { service, events } = newService();
    const customer = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(customer.id);
    await db.prisma.conversation.update({
      where: { id: conversation.id },
      data: { unreadByCustomer: 2 },
    });

    const result = await service.markRead({
      conversationId: conversation.id,
      actor: customerActor(customer.id),
    });

    expect(result.updated).toBe(0);
    expect(
      (await db.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } }))
        .unreadByCustomer,
    ).toBe(0);
    expect(events.map((e) => e.event)).toEqual(['chat:read']);
  });

  it('getOrCreateForCustomer gọi song song → chỉ một hội thoại', async () => {
    const { service } = newService();
    const customer = await customerWithoutConversation();

    const results = await Promise.all(
      Array.from({ length: 5 }, () => service.getOrCreateForCustomer(customer.id)),
    );

    expect(new Set(results.map((c) => c.id)).size).toBe(1);
    expect(await db.prisma.conversation.count({ where: { customerId: customer.id } })).toBe(1);
  });
});

// ---------- GET /conversations ----------

describe('GET /conversations', () => {
  it('admin: kèm tên khách, tin cuối ≤ 80 ký tự, mới hoạt động trước', async () => {
    const { service } = newService(() => new Date('2030-01-01T00:00:00.000Z'));
    const customer = await customerWithoutConversation();
    const conversation = await service.getOrCreateForCustomer(customer.id);
    await service.createMessage({
      conversationId: conversation.id,
      text: 'a'.repeat(200),
      clientId: 'long',
      actor: customerActor(customer.id),
    });

    const { items } = bodyAs(
      await request(app)
        .get('/conversations')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200),
      conversationsBody,
    );

    expect(items.length).toBeGreaterThanOrEqual(SEED_COUNTS.conversations);
    expect(items[0]).toMatchObject({ id: conversation.id, customerName: customer.name });
    expect([...(items[0]?.lastMessage?.text ?? '')]).toHaveLength(PREVIEW_LENGTH);
    expect(items[0]?.lastMessage?.text.endsWith('…')).toBe(true);
    const times = items.map((c) => (c.lastMessageAt ? Date.parse(c.lastMessageAt) : -Infinity));
    expect(times).toEqual([...times].sort((x, y) => y - x));
  });

  it('khách → 403', async () => {
    const res = await request(app)
      .get('/conversations')
      .set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(403);
  });
});

// ---------- GET /conversations/:id/messages ----------

describe('GET /conversations/:id/messages', () => {
  let conversationId = '';
  let ownerToken = '';
  const TOTAL = 35;

  beforeAll(async () => {
    // Mọi tin cùng thời điểm, để kiểm tra id phân định thứ tự khi createdAt trùng nhau.
    const sameTime = new Date('2026-12-13T07:00:00.000Z');
    const { service } = newService(() => sameTime);
    const customer = await customerWithoutConversation();
    ownerToken = await tokenForCustomer(customer.id);
    conversationId = (await service.getOrCreateForCustomer(customer.id)).id;
    for (let i = 0; i < TOTAL; i++) {
      await service.createMessage({
        conversationId,
        text: `tin ${i}`,
        clientId: `m${i}`,
        actor: customerActor(customer.id),
      });
    }
  });

  const page = (query: string, token = adminToken) =>
    request(app)
      .get(`/conversations/${conversationId}/messages${query}`)
      .set('Authorization', `Bearer ${token}`);

  it('phân trang ngược bằng `before`: đủ mọi tin, không trùng, không sót, mỗi trang tăng dần', async () => {
    const pages: string[][] = [];
    let before: string | undefined;
    for (;;) {
      const body = bodyAs(
        await page(`?limit=10${before ? `&before=${before}` : ''}`).expect(200),
        messagesPageBody,
      );
      pages.push(body.items.map((m) => m.id));
      if (!body.hasMore) break;
      before = body.items[0]?.id;
    }

    expect(pages.map((p) => p.length)).toEqual([10, 10, 10, 5]);
    const all = pages.toReversed().flat();
    const expected = await db.prisma.message.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    expect(all).toEqual(expected.map((m) => m.id));
  });

  it('mặc định 30 tin mới nhất', async () => {
    const body = bodyAs(await page('').expect(200), messagesPageBody);

    expect(body.items).toHaveLength(30);
    expect(body.hasMore).toBe(true);
  });

  it('chủ hội thoại xem được; khách khác → 404', async () => {
    await page('', ownerToken).expect(200);
    const res = await page('', customerToken);

    expect(res.status).toBe(404);
  });

  it('`before` của hội thoại khác → 400 ở path before', async () => {
    const other = await db.prisma.message.findFirstOrThrow({
      where: { conversationId: { not: conversationId } },
    });
    const res = await page(`?before=${other.id}`);

    expect(res.status).toBe(400);
    expect(errorOf(res)).toMatchObject({ code: 'VALIDATION', details: [{ path: 'before' }] });
  });

  it.each(['?limit=0', '?limit=51', '?limit=abc'])('%s → 400', async (query) => {
    const res = await page(query);

    expect(res.status).toBe(400);
  });

  it('hội thoại không tồn tại → 404', async () => {
    const res = await request(app)
      .get('/conversations/khong-ton-tai/messages')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
  });
});
