import type { OrderListItem } from '@shoppulse/shared-types';
import { describe, expect, it } from 'vitest';

import { detailOf, makeOrder, page } from '@/features/orders/orders.fixtures';
import { DEFAULT_ORDER_FILTERS } from '@/features/orders/orderFilters';
import { ordersApi } from '@/features/orders/ordersApi';
import { orderCreated, orderUpdated, toOrder } from '@/socket/realtimeEvents.fixtures';
import { makeStore } from '@/store';

import {
  cachedOrderVersions,
  collectOrderChanges,
  emptyOrderChanges,
  formatOrderAnnouncement,
} from './orderAnnouncements';

const changes = (created: string[], updated: [string, OrderListItem][] = []) => ({
  created: new Set(created),
  updated: new Map(
    updated.map(([id, order]) => [
      id,
      { code: order.code, status: order.status, version: order.version },
    ]),
  ),
});

describe('formatOrderAnnouncement', () => {
  it.each([
    [changes([]), null],
    [changes(['a']), '1 đơn mới'],
    [changes(['a', 'b', 'c']), '3 đơn mới'],
    [
      changes(['a', 'b', 'c'], [['x', makeOrder({ code: 'SP1' })]]),
      '3 đơn mới, 1 đơn đổi trạng thái',
    ],
    [
      changes(
        [],
        [
          ['x', makeOrder({ code: 'SP1' })],
          ['y', makeOrder({ code: 'SP2' })],
        ],
      ),
      '2 đơn đổi trạng thái',
    ],
    [
      changes([], [['x', makeOrder({ code: 'SP1024', status: 'cancelled' })]]),
      'Đơn SP1024 chuyển sang Đã huỷ',
    ],
  ])('%o → %s', (input, expected) => {
    expect(formatOrderAnnouncement(input)).toBe(expected);
  });
});

describe('collectOrderChanges', () => {
  it('chỉ nhận version lớn hơn hẳn bản trong cache; đơn không có trong cache vẫn nhận', () => {
    const into = emptyOrderChanges();
    const cached = new Map([
      ['o_same', 2],
      ['o_old', 3],
      ['o_newer', 1],
    ]);
    collectOrderChanges(
      into,
      [
        orderUpdated(toOrder(makeOrder({ id: 'o_same', version: 2 }))),
        orderUpdated(toOrder(makeOrder({ id: 'o_old', version: 2 }))),
        orderUpdated(toOrder(makeOrder({ id: 'o_newer', version: 2 }))),
        orderUpdated(toOrder(makeOrder({ id: 'o_far', version: 7 }))),
      ],
      () => cached,
    );
    expect([...into.updated.keys()]).toEqual(['o_newer', 'o_far']);
  });

  it('đơn mới đã có trong cache không tính là mới; giữ trạng thái của version cao nhất', () => {
    const into = emptyOrderChanges();
    const cached = new Map([['o_known', 1]]);
    collectOrderChanges(
      into,
      [
        orderCreated(makeOrder({ id: 'o_known' })),
        orderUpdated(toOrder(makeOrder({ id: 'o_a', status: 'packing', version: 3 }))),
        orderUpdated(toOrder(makeOrder({ id: 'o_a', status: 'confirmed', version: 2 }))),
      ],
      () => cached,
    );
    expect(into.created.size).toBe(0);
    expect(into.updated.get('o_a')).toMatchObject({ status: 'packing', version: 3 });
  });

  it('lô không có sự kiện đơn → không đọc cache', () => {
    let reads = 0;
    collectOrderChanges(emptyOrderChanges(), [], () => {
      reads += 1;
      return new Map();
    });
    expect(reads).toBe(0);
  });
});

describe('cachedOrderVersions', () => {
  it('lấy version lớn nhất của mỗi đơn trong mọi trang `getOrders` và chi tiết `getOrder`', () => {
    const store = makeStore();
    const a = makeOrder({ id: 'o_a', version: 2 });
    const b = makeOrder({ id: 'o_b', version: 1 });
    const filters = DEFAULT_ORDER_FILTERS;
    store.dispatch(
      ordersApi.util.upsertQueryEntries([
        { endpointName: 'getOrders', arg: filters, value: page([a, b]) },
        {
          endpointName: 'getOrders',
          arg: { ...filters, page: 2 },
          value: page([{ ...a, version: 3 }]),
        },
        { endpointName: 'getOrder', arg: 'o_b', value: detailOf({ ...b, version: 4 }) },
      ]),
    );
    expect(Object.fromEntries(cachedOrderVersions(store.getState()))).toEqual({
      o_a: 3,
      o_b: 4,
    });
  });
});
