import type {
  BulkStatusResponse,
  Customer,
  OrderDetail,
  OrderListItem,
  OrderStatus,
  Paginated,
} from '@shoppulse/shared-types';
import { http, HttpResponse, type JsonBodyType } from 'msw';

import { api, server } from '@/test/msw';

async function toResponse(value: JsonBodyType | Response | Promise<JsonBodyType | Response>) {
  const resolved = await value;
  return resolved instanceof Response ? resolved : HttpResponse.json(resolved);
}

export const CUSTOMER: Customer = {
  id: 'c_1',
  name: 'Nguyễn Văn An',
  email: 'an@example.com',
  phone: '0901234567',
};

let seq = 0;

export function makeOrder(overrides: Partial<OrderListItem> = {}): OrderListItem {
  seq += 1;
  const id = overrides.id ?? `o_${String(seq)}`;
  return {
    id,
    code: `SP${String(1000 + seq)}`,
    customerId: CUSTOMER.id,
    customerName: CUSTOMER.name,
    items: [
      { productId: 'p_1', name: 'Áo thun', qty: 2, price: 150_000, cost: 90_000 },
      { productId: 'p_2', name: 'Mũ lưỡi trai', qty: 1, price: 950_000, cost: 600_000 },
    ],
    total: 1_250_000,
    status: 'pending',
    createdAt: '2026-12-15T08:00:00.000Z',
    updatedAt: '2026-12-15T08:00:00.000Z',
    version: 1,
    ...overrides,
  };
}

export function detailOf(order: OrderListItem, overrides: Partial<OrderDetail> = {}): OrderDetail {
  const { customerName: _name, ...rest } = order;
  return { ...rest, customer: CUSTOMER, ...overrides };
}

export function page(items: OrderListItem[], extra: Partial<Paginated<OrderListItem>> = {}) {
  return { items, page: 1, pageSize: 20, total: items.length, ...extra };
}

type ListResponder = (
  url: URL,
) => Paginated<OrderListItem> | Response | Promise<Paginated<OrderListItem> | Response>;

/** Handler MSW cho màn Orders; ghi lại mọi request để test kiểm tra phía "server". */
export function mockOrdersApi(options: {
  list: ListResponder;
  detail?: (id: string) => OrderDetail | Response | Promise<OrderDetail | Response>;
  patch?: (id: string, body: { to: OrderStatus; version: number }) => Response | Promise<Response>;
  bulk?: (body: {
    to: OrderStatus;
    items: { id: string; version: number }[];
  }) => BulkStatusResponse | Response | Promise<BulkStatusResponse | Response>;
}) {
  const calls = {
    list: [] as URL[],
    detail: [] as string[],
    patch: [] as { id: string; to: OrderStatus; version: number }[],
    bulk: [] as { to: OrderStatus; items: { id: string; version: number }[] }[],
  };
  server.use(
    http.get(api('/orders'), ({ request }) => {
      const url = new URL(request.url);
      calls.list.push(url);
      return toResponse(options.list(url));
    }),
    http.get(api('/orders/:id'), ({ params }) => {
      const id = String(params.id);
      calls.detail.push(id);
      if (!options.detail)
        return HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Không tìm thấy đơn hàng' } },
          { status: 404 },
        );
      return toResponse(options.detail(id));
    }),
    http.patch(api('/orders/:id/status'), async ({ params, request }) => {
      const body = (await request.json()) as { to: OrderStatus; version: number };
      const id = String(params.id);
      calls.patch.push({ id, ...body });
      if (!options.patch)
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 });
      return options.patch(id, body);
    }),
    http.post(api('/orders/bulk-status'), async ({ request }) => {
      const body = (await request.json()) as {
        to: OrderStatus;
        items: { id: string; version: number }[];
      };
      calls.bulk.push(body);
      if (!options.bulk)
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 });
      return toResponse(options.bulk(body));
    }),
  );
  return calls;
}

export const errorBody = (code: string, message: string, status: number) =>
  HttpResponse.json({ error: { code, message } }, { status });
