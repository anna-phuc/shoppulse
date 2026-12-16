import { describe, expect, it } from 'vitest';

import { makeStore } from '@/store';
import { authenticated } from '@/test/render';

import { DEFAULT_ORDER_FILTERS } from './orderFilters';
import { detailOf, makeOrder, mockOrdersApi, page } from './orders.fixtures';
import { orderSaved, ordersApi, reloadOrder } from './ordersApi';

const pageOne = DEFAULT_ORDER_FILTERS;
const pendingOnly = { ...DEFAULT_ORDER_FILTERS, status: ['pending' as const] };

async function storeWithCaches() {
  const a = makeOrder({ id: 'o_a', code: 'SPA', status: 'pending', version: 2 });
  const b = makeOrder({ id: 'o_b', code: 'SPB', status: 'shipping' });
  const calls = mockOrdersApi({
    list: (url) => (url.searchParams.get('status') === 'pending' ? page([a]) : page([a, b])),
    detail: () => detailOf(a),
  });
  const store = makeStore({ auth: authenticated() });
  await store.dispatch(ordersApi.endpoints.getOrders.initiate(pageOne));
  await store.dispatch(ordersApi.endpoints.getOrders.initiate(pendingOnly));
  await store.dispatch(ordersApi.endpoints.getOrder.initiate('o_a'));
  const read = () => ({
    pageOne: ordersApi.endpoints.getOrders.select(pageOne)(store.getState()).data,
    pendingOnly: ordersApi.endpoints.getOrders.select(pendingOnly)(store.getState()).data,
    detail: ordersApi.endpoints.getOrder.select('o_a')(store.getState()).data,
  });
  return { store, a, calls, read };
}

describe('orderSaved', () => {
  it('ghi đơn mới vào cache chi tiết và mọi trang danh sách đang có đơn đó, giữ customer/customerName', async () => {
    const { store, a, read } = await storeWithCaches();
    const { customerName: _name, ...saved } = { ...a, status: 'confirmed' as const, version: 3 };

    store.dispatch(orderSaved(saved));

    const after = read();
    expect(after.pageOne?.items.find((o) => o.id === 'o_a')).toMatchObject({
      status: 'confirmed',
      version: 3,
      customerName: a.customerName,
    });
    expect(after.pendingOnly?.items[0]).toMatchObject({ status: 'confirmed', version: 3 });
    expect(after.detail).toMatchObject({
      status: 'confirmed',
      version: 3,
      customer: { id: 'c_1' },
    });
    expect(after.pageOne?.items.find((o) => o.id === 'o_b')?.status).toBe('shipping');
  });

  it('bỏ qua bản cũ hơn bản đang có trong cache (version nhỏ hơn)', async () => {
    const { store, a, read } = await storeWithCaches();
    const before = read();
    const { customerName: _name, ...stale } = { ...a, status: 'cancelled' as const, version: 1 };

    store.dispatch(orderSaved(stale));

    expect(read()).toEqual(before);
  });
});

describe('reloadOrder', () => {
  it('gọi lại đúng GET /orders/:id (bỏ qua cache) rồi vá dòng trong danh sách, không gọi GET /orders', async () => {
    const { store, read } = await storeWithCaches();
    const fresh = makeOrder({ id: 'o_a', code: 'SPA', status: 'cancelled', version: 5 });
    const calls = mockOrdersApi({ list: () => page([]), detail: () => detailOf(fresh) });

    await store.dispatch(reloadOrder('o_a'));

    expect(read().pageOne?.items.find((o) => o.id === 'o_a')).toMatchObject({
      status: 'cancelled',
      version: 5,
    });
    expect(read().detail?.version).toBe(5);
    expect(calls.detail).toEqual(['o_a']);
    expect(calls.list).toHaveLength(0);
  });
});
