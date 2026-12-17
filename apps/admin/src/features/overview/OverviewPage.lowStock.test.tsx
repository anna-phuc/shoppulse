import type { Product, SyncedEvent } from '@shoppulse/shared-types';
import { act, screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { serverError } from '@/features/kpi/kpi.fixtures';
import { mockReducedMotion } from '@/features/kpi/reducedMotion.fixtures';
import {
  inventoryLow,
  orderWithItems,
  productCatalog,
} from '@/features/inventory/inventory.fixtures';
import { eventsReceived } from '@/socket/socketActions';
import { api, server } from '@/test/msw';
import { authenticated, renderWithStore } from '@/test/render';

import { block, mockOverviewApi } from './overview.fixtures';
import { OverviewPage } from './OverviewPage';

afterEach(() => {
  vi.restoreAllMocks();
});

/** "Server" có thể đổi tồn kho giữa hai lần tải (ví dụ sau `inventory:low`). */
function renderPanel() {
  mockReducedMotion(true);
  let products = productCatalog();
  const calls = mockOverviewApi({ products: () => products });
  const view = renderWithStore(<OverviewPage />, { auth: authenticated() });
  const receive = (...events: SyncedEvent[]) => {
    act(() => {
      view.store.dispatch(eventsReceived(events));
    });
  };
  const setProducts = (update: (list: Product[]) => Product[]) => {
    products = update(products);
  };
  return { ...view, calls, receive, setProducts };
}

const panel = () => block('low-stock');
const panelItems = () =>
  within(within(panel()).getByRole('list', { name: 'Sắp hết hàng' })).getAllByRole('listitem');
const itemOf = (name: string) => {
  const item = within(panel()).getByText(name).closest('li');
  if (!item) throw new Error(`Panel không có ${name}`);
  return item;
};

/** Mọi request `/products` của test đều có `lowStock=true`: Overview không tải danh sách đầy đủ. */
function expectOnlyLowStockRequests(urls: readonly URL[]) {
  expect(urls.length).toBeGreaterThan(0);
  for (const url of urls) expect(url.searchParams.get('lowStock')).toBe('true');
}

describe('Overview: panel Sắp hết hàng', () => {
  it('hiện sản phẩm dưới ngưỡng với tồn kho/ngưỡng và Progress đỏ; "Xem tất cả" mở tab Sắp hết của Inventory', async () => {
    const { calls } = renderPanel();

    expect(await within(panel()).findByText('Giày chạy bộ')).toBeTruthy();
    expect(panelItems()).toHaveLength(1);
    const item = itemOf('Giày chạy bộ');
    expect(item.textContent).toContain('4/10');
    const bar = within(item).getByRole('progressbar', { name: 'Tồn kho 4, ngưỡng 10' });
    expect(bar.getAttribute('aria-valuenow')).toBe('40');
    expect(item.querySelector('.ant-progress-status-exception')).toBeTruthy();

    expect(within(panel()).getByRole('link', { name: 'Xem tất cả' }).getAttribute('href')).toBe(
      '/admin/inventory?view=low',
    );
    expectOnlyLowStockRequests(calls.products.list);
  });

  it('inventory:low của sản phẩm chưa có trong panel → tải lại `?lowStock=true`, sản phẩm đó xuất hiện', async () => {
    const { calls, receive, setProducts } = renderPanel();
    await within(panel()).findByText('Giày chạy bộ');
    const before = calls.products.list.length;

    // Server: một đơn vừa làm "Áo thun cổ tròn" xuống dưới ngưỡng (30 → 8, ngưỡng 10).
    setProducts((list) => list.map((p) => (p.id === 'p_ao' ? { ...p, stock: 8 } : p)));
    receive(inventoryLow({ productId: 'p_ao', stock: 8, threshold: 10 }));

    await waitFor(() => {
      expect(calls.products.list.length).toBe(before + 1);
    });
    expect(await within(panel()).findByText('Áo thun cổ tròn')).toBeTruthy();
    expect(itemOf('Áo thun cổ tròn').textContent).toContain('8/10');
    expectOnlyLowStockRequests(calls.products.list);
  });

  it('order:created trừ tồn kho của sản phẩm đang ở panel → panel hiện tồn kho mới, không tải lại', async () => {
    const { calls, receive } = renderPanel();
    await within(panel()).findByText('Giày chạy bộ');
    const before = calls.products.list.length;

    receive(orderWithItems([['p_low', 3]]));

    // Cache được vá bằng upsert (store báo subscriber ở nhịp sau): chờ UI phản ánh sự kiện.
    await waitFor(() => {
      expect(itemOf('Giày chạy bộ').textContent).toContain('1/10');
    });
    expect(calls.products.list.length).toBe(before);
    expectOnlyLowStockRequests(calls.products.list);
  });

  it('/products lỗi → chỉ panel báo lỗi, các khối khác vẫn hiện', async () => {
    renderPanel();
    server.use(http.get(api('/products'), serverError));

    expect(await within(panel()).findByText('Không tải được danh sách sắp hết hàng.')).toBeTruthy();
    expect(await screen.findByRole('group', { name: 'Doanh thu hôm nay' })).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});
