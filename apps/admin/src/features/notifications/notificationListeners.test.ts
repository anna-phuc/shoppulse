import type { SyncedEvent } from '@shoppulse/shared-types';
import { addListener } from '@reduxjs/toolkit';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { sessionEnded, sessionStarted } from '@/features/auth/authSlice';
import { activeConversationChanged, pageVisibilityChanged } from '@/features/inbox/chatSlice';
import {
  chatMessage,
  makeConversation,
  makeMessage,
  mockInboxApi,
} from '@/features/inbox/inbox.fixtures';
import { inboxApi } from '@/features/inbox/inboxApi';
import {
  inventoryLow,
  mockProductsApi,
  productCatalog,
} from '@/features/inventory/inventory.fixtures';
import { productsApi } from '@/features/inventory/productsApi';
import { api } from '@/services/api';
import { eventsReceived } from '@/socket/socketActions';
import { makeStore } from '@/store';
import { api as apiUrl, deferred, server } from '@/test/msw';
import { ADMIN, authenticated } from '@/test/render';

import {
  notificationsReceived,
  selectNotifications,
  selectUnreadCount,
} from './notificationsSlice';

const CONVERSATIONS = [
  makeConversation({ id: 'conv_1', customerId: 'c_1', customerName: 'Nguyễn An' }),
  makeConversation({ id: 'conv_2', customerId: 'c_2', customerName: 'Trần Bình' }),
];

function setup() {
  const chime = { play: vi.fn<() => void>(), preview: vi.fn<() => void>() };
  const store = makeStore({ auth: authenticated(), chime });
  const receive = (...events: SyncedEvent[]) => store.dispatch(eventsReceived(events));
  const notifications = () => selectNotifications(store.getState());
  const ids = () => notifications().map((item) => item.id);
  return { store, chime, receive, notifications, ids };
}

/** Nạp sẵn cache danh sách sản phẩm và hội thoại (như khi đã mở Inventory và Inbox). */
async function withCaches(store: ReturnType<typeof makeStore>) {
  const productCalls = mockProductsApi();
  const inboxCalls = mockInboxApi({ conversations: () => CONVERSATIONS });
  await store.dispatch(productsApi.endpoints.getProducts.initiate({}));
  await store.dispatch(inboxApi.endpoints.getConversations.initiate());
  return { productCalls, inboxCalls };
}

const fromCustomer = (conversationId: string, text = 'Shop ơi còn hàng không?') =>
  chatMessage(makeMessage({ conversationId, sender: 'customer', text }));

/** Sự kiện đối chứng: thông báo của nó xuất hiện nghĩa là các lô trước đã xử lý xong. */
const CONTROL = () => inventoryLow({ productId: 'p_low', stock: 3, threshold: 10 });

describe('nguồn inventory:low', () => {
  it('tên lấy từ cache; tiêu đề, nội dung, link Inventory tab Sắp hết; id theo seq', async () => {
    const { store, receive, notifications } = setup();
    const { productCalls } = await withCaches(store);
    const event = inventoryLow({ productId: 'p_ao', stock: 9, threshold: 10 });
    receive(event);

    await vi.waitFor(() => {
      expect(notifications()).toHaveLength(1);
    });
    expect(notifications()[0]).toEqual({
      id: `inventory_low:${String(event.envelope.seq)}`,
      kind: 'inventory_low',
      subject: 'p_ao',
      title: 'Sắp hết hàng: Áo thun cổ tròn',
      body: 'Còn 9, ngưỡng 10.',
      link: '/admin/inventory?view=low',
      createdAt: event.envelope.ts,
      read: false,
      count: 1,
    });
    expect(productCalls.list).toHaveLength(1);
  });

  it('chưa có cache sản phẩm → GET /products một lần rồi dùng tên', async () => {
    const { receive, notifications } = setup();
    const calls = mockProductsApi();
    receive(inventoryLow({ productId: 'p_mu', stock: 5, threshold: 20 }));
    await vi.waitFor(() => {
      expect(notifications()).toHaveLength(1);
    });
    expect(notifications()[0]?.title).toBe('Sắp hết hàng: Mũ lưỡi trai');
    expect(calls.list).toHaveLength(1);
  });

  it('GET /products lỗi → chữ mặc định, không ném', async () => {
    const { receive, notifications } = setup();
    server.use(http.get(apiUrl('/products'), () => new HttpResponse(null, { status: 500 })));
    receive(inventoryLow({ productId: 'p_x', stock: 2, threshold: 10 }));
    await vi.waitFor(() => {
      expect(notifications()).toHaveLength(1);
    });
    expect(notifications()[0]).toMatchObject({
      title: 'Sắp hết hàng',
      body: 'Một sản phẩm còn 2 (ngưỡng 10).',
    });
  });
});

describe('nguồn chat:message', () => {
  it('(bắt buộc 4) đang mở ĐÚNG hội thoại, trang hiện → KHÔNG có thông báo; đối chứng các trường hợp khác', async () => {
    const { store, receive, notifications, ids } = setup();
    await withCaches(store);
    store.dispatch(activeConversationChanged('conv_1'));
    store.dispatch(pageVisibilityChanged(true));

    receive(fromCustomer('conv_1'));
    receive(CONTROL());
    await vi.waitFor(() => {
      expect(notifications().some((item) => item.kind === 'inventory_low')).toBe(true);
    });
    expect(notifications().filter((item) => item.kind === 'chat')).toEqual([]);

    // Đối chứng 1: hội thoại khác đang mở → có.
    receive(fromCustomer('conv_2', 'Cho mình hỏi size'));
    await vi.waitFor(() => {
      expect(notifications().filter((item) => item.subject === 'conv_2')).toHaveLength(1);
    });
    expect(notifications().find((item) => item.subject === 'conv_2')).toMatchObject({
      kind: 'chat',
      title: 'Tin nhắn mới từ Trần Bình',
      body: 'Cho mình hỏi size',
      link: '/admin/inbox?customer=c_2',
    });

    // Đối chứng 2: rời Inbox (activeConversationId null) → tin của conv_1 có thông báo.
    store.dispatch(activeConversationChanged(null));
    receive(fromCustomer('conv_1'));
    await vi.waitFor(() => {
      expect(notifications().filter((item) => item.subject === 'conv_1')).toHaveLength(1);
    });
    expect(ids()).toHaveLength(3);
  });

  it('(Q4) đang mở đúng hội thoại nhưng tab ẩn → có thông báo; hiện lại → tự đánh dấu đã đọc', async () => {
    const { store, receive, notifications } = setup();
    await withCaches(store);
    store.dispatch(activeConversationChanged('conv_1'));
    store.dispatch(pageVisibilityChanged(false));

    receive(fromCustomer('conv_1'));
    await vi.waitFor(() => {
      expect(selectUnreadCount(store.getState())).toBe(1);
    });

    store.dispatch(pageVisibilityChanged(true));
    expect(selectUnreadCount(store.getState())).toBe(0);
    expect(notifications()[0]?.read).toBe(true);
  });

  it('mở hội thoại trong Inbox → thông báo chat của hội thoại đó thành đã đọc, hội thoại khác giữ nguyên', async () => {
    const { store, receive, notifications } = setup();
    await withCaches(store);
    receive(fromCustomer('conv_1'), fromCustomer('conv_2'));
    await vi.waitFor(() => {
      expect(notifications()).toHaveLength(2);
    });

    store.dispatch(activeConversationChanged('conv_1'));
    expect(notifications().map((item) => [item.subject, item.read])).toEqual(
      expect.arrayContaining([
        ['conv_1', true],
        ['conv_2', false],
      ]),
    );
  });

  it('tin của admin (tab khác, chính mình) → không có thông báo', async () => {
    const { store, receive, notifications } = setup();
    await withCaches(store);
    receive(chatMessage(makeMessage({ conversationId: 'conv_1', sender: 'admin' })));
    receive(CONTROL());
    await vi.waitFor(() => {
      expect(notifications()).toHaveLength(1);
    });
    expect(notifications()[0]?.kind).toBe('inventory_low');
  });

  it('hội thoại chưa có trong cache → GET /conversations, link ?customer=; không tìm thấy → chữ mặc định', async () => {
    const { receive, notifications } = setup();
    const calls = mockInboxApi({ conversations: () => CONVERSATIONS });
    receive(fromCustomer('conv_2'));
    await vi.waitFor(() => {
      expect(notifications()).toHaveLength(1);
    });
    expect(notifications()[0]).toMatchObject({
      title: 'Tin nhắn mới từ Trần Bình',
      link: '/admin/inbox?customer=c_2',
    });

    receive(fromCustomer('conv_moi'));
    await vi.waitFor(() => {
      expect(notifications()).toHaveLength(2);
    });
    expect(notifications().find((item) => item.subject === 'conv_moi')).toMatchObject({
      title: 'Tin nhắn mới từ khách',
      link: '/admin/inbox',
    });
    expect(calls.conversations).toBe(2);
  });

  it('nội dung là text thuần, cắt 80 ký tự kèm "…"', async () => {
    const { store, receive, notifications } = setup();
    await withCaches(store);
    const long = `<b>${'a'.repeat(100)}</b>`;
    receive(fromCustomer('conv_1', long));
    await vi.waitFor(() => {
      expect(notifications()).toHaveLength(1);
    });
    expect(notifications()[0]?.body).toBe(`${long.slice(0, 80)}…`);
  });
});

describe('một lần ghi mỗi lô', () => {
  it('lô nhiều sự kiện → đúng một notificationsReceived', async () => {
    const { store, receive, notifications } = setup();
    await withCaches(store);
    let writes = 0;
    store.dispatch(
      addListener({
        actionCreator: notificationsReceived,
        effect: () => {
          writes += 1;
        },
      }),
    );
    receive(
      inventoryLow({ productId: 'p_ao', stock: 9, threshold: 10 }),
      inventoryLow({ productId: 'p_mu', stock: 9, threshold: 20 }),
      fromCustomer('conv_1'),
    );
    await vi.waitFor(() => {
      expect(notifications()).toHaveLength(3);
    });
    expect(writes).toBe(1);
  });
});

describe('(Q6, M9) phiên đổi trong lúc tra tên', () => {
  function heldProducts() {
    const gate = deferred();
    const requested = deferred();
    server.use(
      http.get(apiUrl('/products'), async () => {
        requested.resolve();
        await gate.promise;
        return HttpResponse.json({ items: productCatalog() });
      }),
    );
    return { gate, requested };
  }

  /** Chờ request đang giữ hạ cánh, rồi một macrotask để phần còn lại của effect chạy xong. */
  async function finish(running: readonly PromiseLike<unknown>[]) {
    await Promise.all(running);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it('đối chứng: không đăng xuất → thông báo có tên sau khi response về', async () => {
    const { store, receive, notifications } = setup();
    const { gate, requested } = heldProducts();
    receive(inventoryLow({ productId: 'p_ao', stock: 9, threshold: 10 }));
    await requested.promise;
    const running = store.dispatch(api.util.getRunningQueriesThunk());
    gate.resolve();
    await finish(running);
    expect(notifications().map((item) => item.title)).toEqual(['Sắp hết hàng: Áo thun cổ tròn']);
  });

  it('đăng xuất (sessionEnded) trước khi GET /products trả về → không có thông báo nào', async () => {
    const { store, receive, notifications } = setup();
    const { gate, requested } = heldProducts();
    receive(inventoryLow({ productId: 'p_ao', stock: 9, threshold: 10 }));
    await requested.promise;
    const running = store.dispatch(api.util.getRunningQueriesThunk());

    store.dispatch(sessionEnded());
    gate.resolve();
    await finish(running);

    expect(selectUnreadCount(store.getState())).toBe(0);
    expect(notifications()).toEqual([]);
  });

  it('đăng xuất rồi người KHÁC đăng nhập trước khi response về → không có thông báo nào', async () => {
    const { store, receive, notifications } = setup();
    const { gate, requested } = heldProducts();
    receive(inventoryLow({ productId: 'p_ao', stock: 9, threshold: 10 }));
    await requested.promise;
    const running = store.dispatch(api.util.getRunningQueriesThunk());

    store.dispatch(sessionEnded());
    store.dispatch(sessionStarted({ accessToken: 'tok-2', user: { ...ADMIN, id: 'u_admin_2' } }));
    gate.resolve();
    await finish(running);

    expect(notifications()).toEqual([]);
  });
});
