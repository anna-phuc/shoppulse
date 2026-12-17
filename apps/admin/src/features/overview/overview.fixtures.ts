import type { KpiSeriesResponse, KpiToday, OrderListItem, Product } from '@shoppulse/shared-types';
import { screen, within } from '@testing-library/react';

import { mockKpiApi } from '@/features/kpi/kpi.fixtures';
import { mockProductsApi } from '@/features/inventory/inventory.fixtures';
import { makeOrder, mockOrdersApi, page } from '@/features/orders/orders.fixtures';

/** 10 đơn mới nhất mà `GET /orders?pageSize=10` trả lúc vào trang, mới nhất trước. */
export const RECENT_ROWS: OrderListItem[] = Array.from({ length: 10 }, (_, i) =>
  makeOrder({
    id: `o_recent_${String(i)}`,
    code: `SP${String(7000 - i)}`,
    customerName: `Khách ${String(i)}`,
    createdAt: new Date(Date.parse('2026-12-16T07:00:00.000Z') - i * 60_000).toISOString(),
  }),
);

type Responder<T> = () => T | Response | Promise<T | Response>;

/** MSW cho cả 3 khối của Overview; mỗi khối có thể thay responder riêng (ví dụ trả lỗi). */
export function mockOverviewApi(
  options: {
    today?: Responder<KpiToday>;
    series?: Responder<KpiSeriesResponse>;
    orders?: OrderListItem[] | (() => Response);
    /** Danh sách sản phẩm của "server" (lọc `lowStock` như server); mặc định `productCatalog()`. */
    products?: () => Product[];
  } = {},
) {
  const kpi = mockKpiApi({
    ...(options.today ? { today: options.today } : {}),
    ...(options.series ? { series: options.series } : {}),
  });
  const { orders } = options;
  const ordersCalls = mockOrdersApi({
    list: () =>
      typeof orders === 'function'
        ? orders()
        : page(orders ?? RECENT_ROWS, { pageSize: 10, total: 120 }),
  });
  const products = mockProductsApi(options.products ? { list: options.products } : {});
  return { kpi, orders: ordersCalls, products };
}

/** Thẻ KPI theo tiêu đề. */
export const kpiCard = (title: string) => screen.getByRole('group', { name: title });

/** Số đang hiển thị (phần nhìn thấy, không phải text cho trình đọc màn hình) của một thẻ KPI. */
export function shownKpiValue(title: string): string | null | undefined {
  return kpiCard(title).querySelector('[data-kpi-value]')?.textContent;
}

/** Các dòng của live feed theo thứ tự hiển thị. */
export function feedItems(): HTMLElement[] {
  return within(screen.getByRole('list', { name: 'Đơn mới nhất' })).getAllByRole('listitem');
}

export const block = (name: 'revenue-chart' | 'live-feed' | 'low-stock') => {
  const element = document.querySelector<HTMLElement>(`[data-block="${name}"]`);
  if (!element) throw new Error(`Không thấy khối ${name}`);
  return element;
};
