import type { AckResult, Order, OrderListItem } from '@shoppulse/shared-types';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { createFakeClientFactory } from '@/socket/fakeRealtimeClient';
import { orderCreated, orderUpdated, toOrder } from '@/socket/realtimeEvents.fixtures';
import { eventsReceived, socketConnect, statusChanged } from '@/socket/socketActions';
import { makeStore } from '@/store';
import { deferred } from '@/test/msw';
import { authenticated } from '@/test/render';

import { DEFAULT_ORDER_FILTERS } from './orderFilters';
import { detailOf, makeOrder, mockOrdersApi, page } from './orders.fixtures';
import { ordersApi } from './ordersApi';

const pageOne = DEFAULT_ORDER_FILTERS;
const pendingOnly = { ...DEFAULT_ORDER_FILTERS, status: ['pending' as const] };
const shippingOnly = { ...DEFAULT_ORDER_FILTERS, status: ['shipping' as const] };

const ok = (order: Order): AckResult<Order> => ({ ok: true, data: order });
const fail = (code: 'CONFLICT' | 'INVALID_TRANSITION', details?: unknown): AckResult<Order> => ({
  ok: false,
  error: { code, message: `lỗi ${code}`, ...(details === undefined ? {} : { details }) },
});

/**
 * Store có: trang 1 (A ở dòng 2), trang lọc `pending` (chỉ A), trang lọc `shipping` (không có A),
 * chi tiết A. Client realtime giả đã `connected`; ack của `order:updateStatus` giữ tới khi test trả.
 */
async function setup(options: { detail?: () => Response | ReturnType<typeof detailOf> } = {}) {
  const head = makeOrder({ id: 'o_head', code: 'SPH', status: 'shipping', version: 4 });
  const a = makeOrder({ id: 'o_a', code: 'SPA', status: 'pending', version: 2 });
  const calls = mockOrdersApi({
    list: (url) => {
      const status = url.searchParams.get('status');
      if (status === 'pending') return page([a]);
      if (status === 'shipping') return page([head]);
      return page([head, a]);
    },
    detail: options.detail ?? (() => detailOf(a)),
  });
  const factory = createFakeClientFactory();
  const store = makeStore({
    auth: authenticated(),
    realtime: { createClient: factory.createClient },
  });
  store.dispatch(socketConnect());
  store.dispatch(statusChanged({ status: 'connected', attempt: 0 }));
  const client = factory.clients[0];
  if (!client) throw new Error('Không có client realtime');
  // Giữ subscription (không unsubscribe) để invalidate tag nào cũng làm các trang này tải lại.
  await store.dispatch(ordersApi.endpoints.getOrders.initiate(pageOne));
  await store.dispatch(ordersApi.endpoints.getOrders.initiate(pendingOnly));
  await store.dispatch(ordersApi.endpoints.getOrders.initiate(shippingOnly));
  await store.dispatch(ordersApi.endpoints.getOrder.initiate('o_a'));

  let answer = deferred<AckResult<Order>>();
  client.ackHandlers['order:updateStatus'] = () => answer.promise;
  const reply = async (result: AckResult<Order>, mutation: Promise<unknown>) => {
    answer.resolve(result);
    await mutation;
    answer = deferred<AckResult<Order>>();
  };

  const rowA = (args = pageOne) =>
    ordersApi.endpoints.getOrders
      .select(args)(store.getState())
      .data?.items.find((row) => row.id === 'o_a');
  const list = (args = pageOne) =>
    ordersApi.endpoints.getOrders.select(args)(store.getState()).data;
  const detail = () => ordersApi.endpoints.getOrder.select('o_a')(store.getState()).data;
  const confirmA = () =>
    store.dispatch(
      ordersApi.endpoints.updateOrderStatus.initiate({ id: 'o_a', to: 'confirmed', version: 2 }),
    );
  /** Mốc chờ: request này tới server sau mọi request đã bắt đầu trước nó. */
  const barrier = () =>
    store.dispatch(
      ordersApi.endpoints.getOrder.initiate('o_a', { forceRefetch: true, subscribe: false }),
    );
  return { store, client, calls, a, head, reply, rowA, list, detail, confirmA, barrier };
}

const savedA = (a: OrderListItem, overrides: Partial<Order> = {}) =>
  toOrder({
    ...a,
    status: 'confirmed',
    version: 3,
    updatedAt: '2026-12-16T09:00:00.000Z',
    ...overrides,
  });

describe('updateOrderStatus optimistic: vá cache', () => {
  it('vá ngay chi tiết và mọi trang có đơn (status mới, version + 1, saving); trang không có đơn giữ nguyên', async () => {
    const { client, rowA, list, detail, confirmA, reply, a } = await setup();
    const shippingBefore = list(shippingOnly);

    const mutation = confirmA();

    expect(client.emitted).toEqual([
      { event: 'order:updateStatus', payload: { orderId: 'o_a', to: 'confirmed', version: 2 } },
    ]);
    for (const row of [rowA(pageOne), rowA(pendingOnly), detail()]) {
      expect(row).toMatchObject({ status: 'confirmed', version: 3, saving: true });
    }
    expect(list(shippingOnly)).toBe(shippingBefore);
    await reply(ok(savedA(a)), mutation);
  });

  it('ack ok → gộp đơn server trả (updatedAt thật), bỏ saving; giữ customerName và customer', async () => {
    const { rowA, detail, confirmA, reply, a } = await setup();

    await reply(ok(savedA(a)), confirmA());

    for (const row of [rowA(pageOne), rowA(pendingOnly)]) {
      expect(row).toMatchObject({
        status: 'confirmed',
        version: 3,
        updatedAt: '2026-12-16T09:00:00.000Z',
        customerName: a.customerName,
      });
      expect(row).not.toHaveProperty('saving');
    }
    expect(detail()).toMatchObject({ status: 'confirmed', version: 3, customer: { id: 'c_1' } });
    expect(detail()).not.toHaveProperty('saving');
  });

  it('ack ok nhưng cache đã có bản mới hơn (realtime) → không gộp bản cũ, vẫn bỏ saving', async () => {
    const { store, rowA, detail, confirmA, reply, a } = await setup();
    const mutation = confirmA();
    store.dispatch(
      eventsReceived([orderUpdated(toOrder({ ...a, status: 'cancelled', version: 4 }))]),
    );

    await reply(ok(savedA(a)), mutation);

    expect(rowA()).toMatchObject({ status: 'cancelled', version: 4 });
    expect(rowA()).not.toHaveProperty('saving');
    expect(detail()).toMatchObject({ status: 'cancelled', version: 4 });
  });
});

describe('updateOrderStatus optimistic: ack và order:updated cùng version chỉ áp một lần', () => {
  it('event của chính lần đổi tới trước ack → cache không đổi (cùng object); ack sau đó chỉ bỏ saving', async () => {
    const { store, rowA, list, detail, confirmA, reply, a } = await setup();
    const mutation = confirmA();
    const before = { list: list(), detail: detail() };

    store.dispatch(eventsReceived([orderUpdated(savedA(a))]));

    expect(list()).toBe(before.list);
    expect(detail()).toBe(before.detail);
    await reply(ok(savedA(a)), mutation);
    expect(rowA()).toMatchObject({ status: 'confirmed', version: 3 });
    expect(rowA()).not.toHaveProperty('saving');
  });

  it('event tới sau ack → cache không đổi', async () => {
    const { store, list, detail, confirmA, reply, a } = await setup();
    await reply(ok(savedA(a)), confirmA());
    const before = { list: list(), detail: detail() };

    store.dispatch(eventsReceived([orderUpdated(savedA(a))]));

    expect(list()).toBe(before.list);
    expect(detail()).toBe(before.detail);
  });
});

describe('updateOrderStatus optimistic: hoàn tác theo id', () => {
  it('đơn mới chèn đầu trang trong lúc chờ, rồi ack lỗi → hoàn tác đúng đơn (không theo chỉ số dòng)', async () => {
    const { store, rowA, list, confirmA, reply } = await setup();
    const mutation = confirmA();
    store.dispatch(
      eventsReceived([
        orderCreated(
          makeOrder({
            id: 'o_new',
            code: 'SPN',
            status: 'pending',
            createdAt: '2026-12-16T10:00:00.000Z',
          }),
        ),
      ]),
    );
    expect(list()?.items.map((row) => row.id)).toEqual(['o_new', 'o_head', 'o_a']);

    await reply(fail('INVALID_TRANSITION'), mutation);

    expect(rowA()).toMatchObject({ status: 'pending', version: 2 });
    expect(rowA()).not.toHaveProperty('saving');
    expect(list()?.items.find((row) => row.id === 'o_head')).toMatchObject({
      status: 'shipping',
      version: 4,
    });
    expect(list()?.items.find((row) => row.id === 'o_new')).toMatchObject({ status: 'pending' });
  });

  it('bản mới hơn (v+2) tới trong lúc chờ, rồi ack lỗi → giữ bản mới, chỉ bỏ saving', async () => {
    const { store, rowA, detail, confirmA, reply, a } = await setup();
    const mutation = confirmA();
    store.dispatch(
      eventsReceived([orderUpdated(toOrder({ ...a, status: 'cancelled', version: 4 }))]),
    );

    await reply(fail('INVALID_TRANSITION'), mutation);

    expect(rowA()).toMatchObject({ status: 'cancelled', version: 4 });
    expect(rowA()).not.toHaveProperty('saving');
    expect(detail()).toMatchObject({ status: 'cancelled', version: 4 });
    expect(detail()).not.toHaveProperty('saving');
  });

  it('CONFLICT kèm details.current → hoàn tác rồi ghi bản hiện tại, không GET lại', async () => {
    const { rowA, detail, confirmA, reply, a, calls } = await setup();
    const current = toOrder({ ...a, status: 'cancelled', version: 3 });

    await reply(fail('CONFLICT', { current }), confirmA());

    expect(rowA()).toMatchObject({ status: 'cancelled', version: 3, customerName: a.customerName });
    expect(detail()).toMatchObject({ status: 'cancelled', version: 3, customer: { id: 'c_1' } });
    expect(calls.detail).toEqual(['o_a']);
  });

  it('CONFLICT không có details hợp lệ → hoàn tác rồi GET lại riêng đơn đó', async () => {
    const fresh = makeOrder({ id: 'o_a', code: 'SPA', status: 'cancelled', version: 3 });
    let detailCalls = 0;
    const { rowA, confirmA, reply, calls, store } = await setup({
      detail: () => {
        detailCalls += 1;
        return detailOf(
          detailCalls === 1 ? makeOrder({ id: 'o_a', code: 'SPA', version: 2 }) : fresh,
        );
      },
    });
    await reply(fail('CONFLICT', { current: { id: 'o_a' } }), confirmA());
    await until(store, () => rowA()?.status === 'cancelled');

    expect(rowA()).toMatchObject({ status: 'cancelled', version: 3 });
    expect(calls.detail).toEqual(['o_a', 'o_a']);
    expect(calls.list).toHaveLength(3);
  });
});

describe('updateOrderStatus optimistic: hết giờ ack', () => {
  const timeout: AckResult<Order> = {
    ok: false,
    error: { code: 'UNAVAILABLE', message: 'ACK_TIMEOUT' },
  };

  it('hoàn tác rồi GET lại đơn (server có thể đã đổi); không gửi lại', async () => {
    const fresh = makeOrder({ id: 'o_a', code: 'SPA', status: 'confirmed', version: 3 });
    let detailCalls = 0;
    const { client, rowA, confirmA, reply, calls, store } = await setup({
      detail: () => {
        detailCalls += 1;
        return detailOf(
          detailCalls === 1 ? makeOrder({ id: 'o_a', code: 'SPA', version: 2 }) : fresh,
        );
      },
    });
    await reply(timeout, confirmA());
    await until(store, () => rowA()?.version === 3);

    expect(calls.detail).toEqual(['o_a', 'o_a']);
    expect(rowA()).toMatchObject({ status: 'confirmed', version: 3 });
    expect(rowA()).not.toHaveProperty('saving');
    expect(client.emitted).toHaveLength(1);
    expect(calls.patch).toHaveLength(0);
  });

  it('GET lại cũng lỗi → nuốt lỗi: đơn đã hoàn tác, không có unhandled rejection', async () => {
    let detailCalls = 0;
    const { rowA, confirmA, reply, calls, store } = await setup({
      detail: () => {
        detailCalls += 1;
        return detailCalls === 1
          ? detailOf(makeOrder({ id: 'o_a', code: 'SPA', version: 2 }))
          : HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 });
      },
    });

    const mutation = confirmA();
    await reply(timeout, mutation);
    const result = await mutation;
    await until(store, () => ordersApi.endpoints.getOrder.select('o_a')(store.getState()).isError);

    expect(calls.detail).toEqual(['o_a', 'o_a']);
    expect(result).toMatchObject({ error: { status: 'CUSTOM_ERROR' } });
    expect(rowA()).toMatchObject({ status: 'pending', version: 2 });
    expect(rowA()).not.toHaveProperty('saving');
  });
});

describe('updateOrderStatus: đường truyền', () => {
  it('client chưa kết nối (NOT_CONNECTED, tin chưa gửi) → PATCH REST của T08', async () => {
    const { client, rowA, confirmA, calls, a } = await setup();
    delete client.ackHandlers['order:updateStatus'];
    const result = await confirmA();

    expect(calls.patch).toEqual([{ id: 'o_a', to: 'confirmed', version: 2 }]);
    // Handler PATCH mặc định của fixture trả 500 → hoàn tác.
    expect(result).toMatchObject({ error: { status: 500 } });
    expect(rowA()).toMatchObject({ status: a.status, version: 2 });
  });

  it('thành công (socket và bulk REST) → không tải lại danh sách (không invalidate Order/LIST)', async () => {
    const { confirmA, reply, calls, a, store, barrier } = await setup();
    const listCalls = calls.list.length;

    await reply(ok(savedA(a)), confirmA());
    await barrier();
    expect(calls.list).toHaveLength(listCalls);

    const bulkCalls = mockOrdersApi({
      list: () => page([]),
      detail: () => detailOf(a),
      bulk: () => ({
        results: [
          {
            id: 'o_head',
            ok: true,
            order: toOrder({ ...a, id: 'o_head', status: 'confirmed', version: 5 }),
          },
        ],
      }),
    });
    await store.dispatch(
      ordersApi.endpoints.bulkUpdateStatus.initiate({
        to: 'confirmed',
        items: [{ id: 'o_head', version: 4 }],
      }),
    );
    await barrier();
    expect(bulkCalls.bulk).toHaveLength(1);
    expect(bulkCalls.list).toHaveLength(0);
  });
});

/** Chờ tới khi store thoả điều kiện (theo thay đổi của store, không theo đồng hồ). */
function until(store: { subscribe: (cb: () => void) => () => void }, check: () => boolean) {
  const done = deferred();
  if (check()) return Promise.resolve();
  const unsubscribe = store.subscribe(() => {
    if (check()) {
      unsubscribe();
      done.resolve();
    }
  });
  return done.promise;
}
