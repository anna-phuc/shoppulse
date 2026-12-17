import type {
  InventoryLowPayload,
  OrderListItem,
  Product,
  SyncedEvent,
} from '@shoppulse/shared-types';
import { http, HttpResponse } from 'msw';

import { makeOrder } from '@/features/orders/orders.fixtures';
import { api, server } from '@/test/msw';

export function makeProduct(overrides: Partial<Product> & Pick<Product, 'id'>): Product {
  return {
    name: `Sản phẩm ${overrides.id}`,
    sku: `SKU-${overrides.id}`,
    price: 150_000,
    cost: 90_000,
    stock: 50,
    lowStockThreshold: 10,
    ...overrides,
  };
}

/**
 * 5 sản phẩm, thứ tự như server (tỉ lệ stock/ngưỡng tăng dần):
 * p_low (4/10, sắp hết), p_edge (10/10, đúng bằng ngưỡng: không sắp hết), p_ao (30/10),
 * p_mu (80/20), p_free (0/0, ngưỡng 0: không theo dõi, không sắp hết dù hết hàng).
 */
export function productCatalog(): Product[] {
  return [
    makeProduct({
      id: 'p_low',
      name: 'Giày chạy bộ',
      sku: 'GIAY-01',
      stock: 4,
      lowStockThreshold: 10,
    }),
    makeProduct({
      id: 'p_edge',
      name: 'Tất cổ ngắn',
      sku: 'TAT-01',
      stock: 10,
      lowStockThreshold: 10,
    }),
    makeProduct({
      id: 'p_ao',
      name: 'Áo thun cổ tròn',
      sku: 'AO-01',
      stock: 30,
      lowStockThreshold: 10,
    }),
    makeProduct({
      id: 'p_mu',
      name: 'Mũ lưỡi trai',
      sku: 'MU-01',
      stock: 80,
      lowStockThreshold: 20,
    }),
    makeProduct({
      id: 'p_free',
      name: 'Đồ tặng kèm',
      sku: 'QUA-01',
      stock: 0,
      lowStockThreshold: 0,
    }),
  ];
}

type Responder = Response | Promise<Response>;
export type PatchHandler = (id: string, body: { lowStockThreshold: number }) => Responder;

/**
 * Handler MSW cho `/products`, ghi lại request. `GET` trả `list()` (lọc `stock < ngưỡng` như server
 * khi có `?lowStock=true`); `PATCH` mặc định lưu ngưỡng vào `list` và trả sản phẩm.
 */
export function mockProductsApi(
  options: {
    list?: () => Product[];
    patch?: PatchHandler;
  } = {},
) {
  let products = productCatalog();
  const list = options.list ?? (() => products);
  const calls = {
    list: [] as URL[],
    patch: [] as { id: string; body: { lowStockThreshold: number } }[],
  };
  server.use(
    http.get(api('/products'), ({ request }) => {
      const url = new URL(request.url);
      calls.list.push(url);
      const items = list();
      return HttpResponse.json({
        items:
          url.searchParams.get('lowStock') === 'true'
            ? items.filter((item) => item.stock < item.lowStockThreshold)
            : items,
      });
    }),
    http.patch(api('/products/:id'), async ({ params, request }) => {
      const id = String(params.id);
      const body = (await request.json()) as { lowStockThreshold: number };
      calls.patch.push({ id, body });
      if (options.patch) return options.patch(id, body);
      products = products.map((item) =>
        item.id === id ? { ...item, lowStockThreshold: body.lowStockThreshold } : item,
      );
      const saved = products.find((item) => item.id === id);
      return saved
        ? HttpResponse.json(saved)
        : HttpResponse.json(
            { error: { code: 'NOT_FOUND', message: 'Không tìm thấy sản phẩm' } },
            { status: 404 },
          );
    }),
  );
  return calls;
}

let seq = 5_000;

function envelope<P>(payload: P) {
  seq += 1;
  return { seq, ts: '2026-12-17T03:00:00.000Z', payload };
}

/** `order:created` với các dòng hàng `[productId, qty]`. */
export function orderWithItems(lines: [productId: string, qty: number][]): SyncedEvent {
  const order: OrderListItem = makeOrder({
    items: lines.map(([productId, qty]) => ({
      productId,
      name: productId,
      qty,
      price: 150_000,
      cost: 90_000,
    })),
  });
  return { event: 'order:created', envelope: envelope(order) };
}

export function productUpdated(product: Product): SyncedEvent {
  return { event: 'product:updated', envelope: envelope(product) };
}

export function inventoryLow(payload: InventoryLowPayload): SyncedEvent {
  return { event: 'inventory:low', envelope: envelope(payload) };
}
