import type { SyncedEvent } from '@shoppulse/shared-types';
import { addListener } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';

import { resyncRequired, eventsReceived } from '@/socket/socketActions';
import { makeStore } from '@/store';
import { authenticated } from '@/test/render';

import {
  inventoryLow,
  makeProduct,
  mockProductsApi,
  orderWithItems,
  productUpdated,
} from './inventory.fixtures';
import { productsApi, type ProductsArgs } from './productsApi';

const ALL: ProductsArgs = {};
const LOW: ProductsArgs = { lowStock: true };

async function storeWith(argsList: ProductsArgs[]) {
  const calls = mockProductsApi();
  const store = makeStore({ auth: authenticated() });
  for (const args of argsList)
    await store.dispatch(productsApi.endpoints.getProducts.initiate(args));
  const list = (args: ProductsArgs) =>
    productsApi.endpoints.getProducts.select(args)(store.getState()).data ?? [];
  const stockOf = (args: ProductsArgs, id: string) =>
    list(args).find((product) => product.id === id)?.stock;
  /** Chờ mọi request đang chạy (refetch do invalidate) hạ cánh. */
  const settle = () => Promise.all(store.dispatch(productsApi.util.getRunningQueriesThunk()));
  const receive = (...events: SyncedEvent[]) => store.dispatch(eventsReceived(events));
  return { store, calls, list, stockOf, settle, receive };
}

describe('listener Inventory: order:created', () => {
  it('(bắt buộc 1) đơn có 2 dòng → stock 2 sản phẩm giảm đúng số lượng trong cache, không refetch', async () => {
    const { calls, stockOf, settle, receive } = await storeWith([ALL]);

    receive(
      orderWithItems([
        ['p_ao', 3],
        ['p_mu', 5],
      ]),
    );
    await settle();

    expect(stockOf(ALL, 'p_ao')).toBe(27);
    expect(stockOf(ALL, 'p_mu')).toBe(75);
    expect(stockOf(ALL, 'p_low')).toBe(4);
    expect(calls.list).toHaveLength(1);
  });

  it('trừ cả trong entry lowStock (panel Overview), không tự chèn sản phẩm khác vào entry đó', async () => {
    const { calls, list, stockOf, settle, receive } = await storeWith([ALL, LOW]);

    receive(
      orderWithItems([
        ['p_low', 1],
        ['p_ao', 2],
      ]),
    );
    await settle();

    expect(stockOf(LOW, 'p_low')).toBe(3);
    expect(list(LOW).map((product) => product.id)).toEqual(['p_low']);
    expect(stockOf(ALL, 'p_low')).toBe(3);
    expect(stockOf(ALL, 'p_ao')).toBe(28);
    expect(calls.list).toHaveLength(2);
  });

  it('một lô nhiều sự kiện, hai entry → đúng MỘT lần ghi cache', async () => {
    const { store, receive } = await storeWith([ALL, LOW]);
    let cacheWrites = 0;
    store.dispatch(
      addListener({
        matcher: productsApi.util.upsertQueryEntries.match,
        effect: () => {
          cacheWrites += 1;
        },
      }),
    );

    receive(
      orderWithItems([['p_low', 1]]),
      orderWithItems([
        ['p_ao', 1],
        ['p_mu', 1],
      ]),
      orderWithItems([['p_low', 1]]),
    );

    expect(cacheWrites).toBe(1);
  });

  it('lô không có sự kiện sản phẩm → không ghi cache', async () => {
    const { store, receive } = await storeWith([ALL]);
    let cacheWrites = 0;
    store.dispatch(
      addListener({
        matcher: productsApi.util.upsertQueryEntries.match,
        effect: () => {
          cacheWrites += 1;
        },
      }),
    );

    receive({
      event: 'chat:typing',
      envelope: {
        seq: 1,
        ts: '2026-12-17T03:00:00.000Z',
        payload: { conversationId: 'cv_1', sender: 'customer', isTyping: true },
      },
    });

    expect(cacheWrites).toBe(0);
  });
});

describe('listener Inventory: product:updated, inventory:low', () => {
  it('product:updated ghi đè stock và ngưỡng ở entry đầy đủ, không refetch entry đó', async () => {
    const { calls, list, settle, receive } = await storeWith([ALL]);
    const updated = makeProduct({
      id: 'p_ao',
      name: 'Áo thun cổ tròn',
      sku: 'AO-01',
      stock: 200,
      lowStockThreshold: 25,
    });

    receive(productUpdated(updated));
    await settle();

    expect(list(ALL).find((product) => product.id === 'p_ao')).toEqual(updated);
    expect(calls.list).toHaveLength(1);
  });

  it('inventory:low ghi đè stock ở entry đầy đủ; sản phẩm chưa có trong entry lowStock → tải lại riêng entry đó', async () => {
    const { calls, stockOf, settle, receive } = await storeWith([ALL, LOW]);

    receive(inventoryLow({ productId: 'p_ao', stock: 6, threshold: 10 }));
    await settle();

    expect(stockOf(ALL, 'p_ao')).toBe(6);
    expect(calls.list.map((url) => url.search)).toEqual(['', '?lowStock=true', '?lowStock=true']);
  });

  it('nạp kho làm sản phẩm hết "sắp hết" → entry lowStock tải lại', async () => {
    const { calls, settle, receive } = await storeWith([ALL, LOW]);

    receive(productUpdated(makeProduct({ id: 'p_low', stock: 200, lowStockThreshold: 10 })));
    await settle();

    expect(calls.list.map((url) => url.search)).toEqual(['', '?lowStock=true', '?lowStock=true']);
  });

  it('resync → tải lại cả hai entry (invalidate cả type Product, D-053)', async () => {
    const { store, calls, settle } = await storeWith([ALL, LOW]);

    store.dispatch(resyncRequired());
    await settle();

    expect(calls.list).toHaveLength(4);
  });
});
