import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { eventsReceived } from '@/socket/socketActions';
import { makeStore } from '@/store';
import { deferred } from '@/test/msw';
import { authenticated } from '@/test/render';

import {
  makeProduct,
  mockProductsApi,
  productUpdated,
  type PatchHandler,
} from './inventory.fixtures';
import { productsApi, type ProductsArgs } from './productsApi';

const ALL: ProductsArgs = {};
const LOW: ProductsArgs = { lowStock: true };

async function setup(patch?: PatchHandler) {
  const calls = mockProductsApi(patch ? { patch } : {});
  const store = makeStore({ auth: authenticated() });
  await store.dispatch(productsApi.endpoints.getProducts.initiate(ALL));
  await store.dispatch(productsApi.endpoints.getProducts.initiate(LOW));
  const product = (args: ProductsArgs, id: string) =>
    productsApi.endpoints.getProducts
      .select(args)(store.getState())
      .data?.find((p) => p.id === id);
  const settle = () => Promise.all(store.dispatch(productsApi.util.getRunningQueriesThunk()));
  const update = (id: string, lowStockThreshold: number) =>
    store.dispatch(
      productsApi.endpoints.updateProductThreshold.initiate({ id, lowStockThreshold }),
    );
  return { store, calls, product, settle, update };
}

const serverError = () =>
  HttpResponse.json({ error: { code: 'INTERNAL', message: 'Lỗi máy chủ' } }, { status: 500 });

describe('updateProductThreshold', () => {
  it('lạc quan: ngưỡng đổi ngay trong mọi entry trước khi server trả lời', async () => {
    const hold = deferred<Response>();
    const { product, settle, update } = await setup(() => hold.promise);

    const request = update('p_low', 3);

    expect(product(ALL, 'p_low')?.lowStockThreshold).toBe(3);
    expect(product(LOW, 'p_low')?.lowStockThreshold).toBe(3);
    hold.resolve(HttpResponse.json(makeProduct({ id: 'p_low', stock: 4, lowStockThreshold: 3 })));
    await request;
    await settle();
  });

  it('(bắt buộc 3) PATCH lỗi → giá trị cũ được khôi phục', async () => {
    const hold = deferred<Response>();
    const { product, update } = await setup(() => hold.promise);

    const request = update('p_ao', 50);
    expect(product(ALL, 'p_ao')?.lowStockThreshold).toBe(50);
    hold.resolve(serverError());
    const result = await request;

    expect(result.error).toBeTruthy();
    expect(product(ALL, 'p_ao')?.lowStockThreshold).toBe(10);
  });

  it('PATCH lỗi nhưng trong lúc chờ đã có product:updated đổi ngưỡng → giữ giá trị của sự kiện', async () => {
    const hold = deferred<Response>();
    const { store, product, update } = await setup(() => hold.promise);

    const request = update('p_ao', 50);
    store.dispatch(
      eventsReceived([
        productUpdated(
          makeProduct({
            id: 'p_ao',
            name: 'Áo thun cổ tròn',
            sku: 'AO-01',
            stock: 30,
            lowStockThreshold: 40,
          }),
        ),
      ]),
    );
    hold.resolve(serverError());
    await request;

    expect(product(ALL, 'p_ao')?.lowStockThreshold).toBe(40);
  });

  it('thành công: response có stock khác cache → stock trong cache KHÔNG đổi (stock chỉ đến từ luồng socket)', async () => {
    const { product, settle, update } = await setup(() =>
      HttpResponse.json(makeProduct({ id: 'p_ao', stock: 999, lowStockThreshold: 15 })),
    );

    await update('p_ao', 15);
    await settle();

    expect(product(ALL, 'p_ao')).toMatchObject({ stock: 30, lowStockThreshold: 15 });
  });

  it('thành công → entry lowStock (panel Overview) tải lại; entry đầy đủ không tải lại', async () => {
    const { calls, product, settle, update } = await setup();

    await update('p_ao', 50);
    await settle();

    expect(calls.list.map((url) => url.search)).toEqual(['', '?lowStock=true', '?lowStock=true']);
    expect(product(LOW, 'p_ao')).toMatchObject({ stock: 30, lowStockThreshold: 50 });
  });

  it('lỗi → không tải lại entry nào', async () => {
    const { calls, settle, update } = await setup(() => serverError());

    await update('p_ao', 50);
    await settle();

    expect(calls.list).toHaveLength(2);
  });
});
