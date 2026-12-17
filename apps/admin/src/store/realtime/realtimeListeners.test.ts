import { addListener } from '@reduxjs/toolkit';
import { describe, expect, it, vi } from 'vitest';

import { ordersViewChanged } from '@/features/orders/newOrdersSlice';
import { DEFAULT_ORDER_FILTERS, type OrderFilters } from '@/features/orders/orderFilters';
import { detailOf, makeOrder, mockOrdersApi, page } from '@/features/orders/orders.fixtures';
import { ordersApi } from '@/features/orders/ordersApi';
import { api } from '@/services/api';
import { createFakeClientFactory } from '@/socket/fakeRealtimeClient';
import { orderCreated, orderUpdated, toOrder } from '@/socket/realtimeEvents.fixtures';
import { eventsReceived, socketConnect } from '@/socket/socketActions';
import { makeStore } from '@/store';
import { authenticated } from '@/test/render';

const pageOne: OrderFilters = DEFAULT_ORDER_FILTERS;
const pageTwo: OrderFilters = { ...DEFAULT_ORDER_FILTERS, page: 2 };
const shippingOnly: OrderFilters = { ...DEFAULT_ORDER_FILTERS, status: ['shipping'] };
const pendingOnly: OrderFilters = { ...DEFAULT_ORDER_FILTERS, status: ['pending'] };
const searching: OrderFilters = { ...DEFAULT_ORDER_FILTERS, q: 'an' };

/** 20 đơn (đủ một trang), tổng 45 đơn. */
const rows = Array.from({ length: 20 }, (_, i) =>
  makeOrder({ id: `o_${String(i)}`, code: `SP${String(5000 + i)}`, status: 'confirmed' }),
);
const firstRow = rows[0] ?? makeOrder();

async function storeWithPages(argsList: OrderFilters[]) {
  const factory = createFakeClientFactory();
  const calls = mockOrdersApi({
    list: (url) => page(rows, { total: 45, page: Number(url.searchParams.get('page') ?? 1) }),
    detail: (id) => detailOf(rows.find((row) => row.id === id) ?? firstRow),
  });
  const store = makeStore({
    auth: authenticated(),
    realtime: { createClient: factory.createClient },
  });
  for (const args of argsList) await store.dispatch(ordersApi.endpoints.getOrders.initiate(args));
  const list = (args: OrderFilters) =>
    ordersApi.endpoints.getOrders.select(args)(store.getState()).data;
  const detail = (id: string) => ordersApi.endpoints.getOrder.select(id)(store.getState()).data;
  return { store, calls, factory, list, detail };
}

const newOrder = (overrides: Parameters<typeof makeOrder>[0] = {}) =>
  toOrder(
    makeOrder({
      customerId: 'c_new',
      createdAt: '2026-12-16T03:00:00.000Z',
      status: 'pending',
      ...overrides,
    }),
  );

describe('listener realtime: order:created', () => {
  it('(1) cache trang 1 không lọc → đơn ở đầu, độ dài không quá pageSize, total + 1', async () => {
    const { store, list } = await storeWithPages([pageOne]);
    const order = newOrder({ id: 'o_new', code: 'SP9001' });

    store.dispatch(eventsReceived([orderCreated(order)]));

    const after = list(pageOne);
    expect(after?.items[0]).toMatchObject({ id: 'o_new', code: 'SP9001' });
    expect(after?.items).toHaveLength(pageOne.pageSize);
    expect(after?.total).toBe(46);
    // Dòng cuối của trang bị đẩy ra.
    expect(after?.items.some((row) => row.id === 'o_19')).toBe(false);
  });

  it('(1b) bộ lọc trạng thái khớp đơn mới → cũng chèn; đơn đã có trong trang → không chèn lại', async () => {
    const { store, list } = await storeWithPages([pendingOnly]);
    const order = newOrder({ id: 'o_new' });

    store.dispatch(eventsReceived([orderCreated(order)]));
    store.dispatch(eventsReceived([orderCreated(order)]));

    expect(list(pendingOnly)?.items.filter((row) => row.id === 'o_new')).toHaveLength(1);
    expect(list(pendingOnly)?.total).toBe(46);
  });

  it('(2) cache trang 2, đang lọc trạng thái khác, hoặc có ô tìm → cache không đổi, newOrdersPending tăng theo bảng đang xem', async () => {
    const { store, list } = await storeWithPages([pageTwo, shippingOnly, searching]);
    const before = { two: list(pageTwo), shipping: list(shippingOnly), search: list(searching) };

    store.dispatch(ordersViewChanged(pageTwo));
    store.dispatch(eventsReceived([orderCreated(newOrder({ id: 'o_x' }))]));
    store.dispatch(ordersViewChanged(shippingOnly));
    store.dispatch(eventsReceived([orderCreated(newOrder({ id: 'o_y' }))]));
    store.dispatch(ordersViewChanged(searching));
    store.dispatch(eventsReceived([orderCreated(newOrder({ id: 'o_z' }))]));

    expect(list(pageTwo)).toBe(before.two);
    expect(list(shippingOnly)).toBe(before.shipping);
    expect(list(searching)).toBe(before.search);
    expect(store.getState().newOrders.newOrdersPending).toBe(3);
  });

  it('(2b) không ở màn Orders → không đếm; về trang 1 không lọc → về 0', async () => {
    const { store } = await storeWithPages([pageTwo]);

    store.dispatch(eventsReceived([orderCreated(newOrder())]));
    expect(store.getState().newOrders.newOrdersPending).toBe(0);

    store.dispatch(ordersViewChanged(pageTwo));
    store.dispatch(eventsReceived([orderCreated(newOrder()), orderCreated(newOrder())]));
    expect(store.getState().newOrders.newOrdersPending).toBe(2);

    store.dispatch(ordersViewChanged({ ...pageOne, pageSize: 50 }));
    expect(store.getState().newOrders.newOrdersPending).toBe(0);
  });

  it('tên khách lấy từ cache theo customerId; không có thì để trống', async () => {
    const { store, list } = await storeWithPages([pageOne]);

    store.dispatch(
      eventsReceived([
        orderCreated(newOrder({ id: 'o_known', customerId: firstRow.customerId })),
        orderCreated(newOrder({ id: 'o_unknown', customerId: 'c_none' })),
      ]),
    );

    const items = list(pageOne)?.items ?? [];
    expect(items.find((row) => row.id === 'o_known')?.customerName).toBe(firstRow.customerName);
    expect(items.find((row) => row.id === 'o_unknown')?.customerName).toBe('');
  });
});

describe('listener realtime: order:updated', () => {
  it('(3) version cũ hơn → bỏ; version mới hơn → vá cả danh sách lẫn chi tiết', async () => {
    const { store, list, detail } = await storeWithPages([pageOne]);
    await store.dispatch(ordersApi.endpoints.getOrder.initiate(firstRow.id));
    const target = toOrder({ ...firstRow, version: 3, status: 'packing' });
    store.dispatch(eventsReceived([orderUpdated(target)]));

    const stale = toOrder({ ...firstRow, version: 2, status: 'cancelled' });
    store.dispatch(eventsReceived([orderUpdated(stale)]));

    expect(list(pageOne)?.items[0]).toMatchObject({
      id: firstRow.id,
      status: 'packing',
      version: 3,
      customerName: firstRow.customerName,
    });
    expect(detail(firstRow.id)).toMatchObject({
      status: 'packing',
      version: 3,
      customer: { id: firstRow.customerId },
    });
  });

  it('đơn đổi sang trạng thái không còn khớp bộ lọc → vẫn ở nguyên chỗ trong trang', async () => {
    const { store, list } = await storeWithPages([
      { ...DEFAULT_ORDER_FILTERS, status: ['confirmed'] },
    ]);
    const args: OrderFilters = { ...DEFAULT_ORDER_FILTERS, status: ['confirmed'] };

    store.dispatch(
      eventsReceived([orderUpdated(toOrder({ ...firstRow, version: 5, status: 'packing' }))]),
    );

    expect(list(args)?.items[0]).toMatchObject({ id: firstRow.id, status: 'packing' });
    expect(list(args)?.items).toHaveLength(20);
  });
});

describe('listener realtime: gom mỗi lô', () => {
  it('(4) lô 50 sự kiện → store báo subscriber ≤ 2 lần', async () => {
    const { store, list, detail } = await storeWithPages([pageOne, pendingOnly]);
    await store.dispatch(ordersApi.endpoints.getOrder.initiate(firstRow.id));
    const events = [
      ...Array.from({ length: 25 }, (_, i) => orderCreated(newOrder({ id: `o_b${String(i)}` }))),
      ...rows.slice(0, 20).map((row) => orderUpdated(toOrder({ ...row, version: 9 }))),
      ...Array.from({ length: 5 }, (_, i) =>
        orderUpdated(toOrder({ ...firstRow, version: 10 + i })),
      ),
    ];
    expect(events).toHaveLength(50);

    let cacheWrites = 0;
    store.dispatch(
      addListener({
        matcher: ordersApi.util.upsertQueryEntries.match,
        effect: () => {
          cacheWrites += 1;
        },
      }),
    );
    let notifications = 0;
    const unsubscribe = store.subscribe(() => {
      notifications += 1;
    });
    store.dispatch(eventsReceived(events));
    // Action vá cache được RTK đánh dấu autoBatch: store dời việc báo subscriber tới khung hình
    // kế tiếp (autoBatchEnhancer mặc định 'raf'). Chờ đúng một requestAnimationFrame – hàng đợi mà
    // store đang dùng – để lần báo đó đã chạy rồi mới đếm; không chờ theo thời gian.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    unsubscribe();

    // Một action ghi cache cho 2 trang + 1 chi tiết.
    expect(cacheWrites).toBe(1);
    expect(notifications).toBeGreaterThanOrEqual(1);
    expect(notifications).toBeLessThanOrEqual(2);
    expect(list(pageOne)?.items[0]?.id).toBe('o_b24');
    expect(list(pageOne)?.total).toBe(45 + 25);
    expect(list(pendingOnly)?.items[0]?.id).toBe('o_b24');
    expect(detail(firstRow.id)?.version).toBe(14);
  });
});

describe('resyncRequired', () => {
  it('(5) → invalidate Order (danh sách + chi tiết), Kpi, Product, Conversation: bảng và Drawer tải lại', async () => {
    const { store, calls, factory } = await storeWithPages([pageOne]);
    await store.dispatch(ordersApi.endpoints.getOrder.initiate(firstRow.id));
    const invalidated: unknown[] = [];
    store.dispatch(
      addListener({
        actionCreator: api.util.invalidateTags,
        effect: (action) => {
          invalidated.push(action.payload);
        },
      }),
    );
    store.dispatch(socketConnect());
    expect(calls.list).toHaveLength(1);
    expect(calls.detail).toHaveLength(1);

    factory.clients[0]?.emitResync();

    await vi.waitFor(() => {
      expect(calls.list).toHaveLength(2);
      expect(calls.detail).toHaveLength(2);
    });
    expect(invalidated).toEqual([['Order', 'Kpi', 'Product', 'Conversation', 'Message']]);
  });
});
