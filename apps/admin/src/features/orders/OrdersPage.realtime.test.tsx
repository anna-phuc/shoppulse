import type { OrderListItem } from '@shoppulse/shared-types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { orderCreated, orderUpdated, toOrder } from '@/socket/realtimeEvents.fixtures';
import { eventsReceived } from '@/socket/socketActions';
import { disableRtlFakeTimers, enableRtlFakeTimers } from '@/test/fakeTimers';
import { historyState, navigation, startHistory } from '@/test/navigation';
import { authenticated, renderWithStore } from '@/test/render';

import { HIGHLIGHT_MS } from './newOrdersSlice';
import { makeOrder, mockOrdersApi, page } from './orders.fixtures';
import { OrdersPage } from './OrdersPage';

const existing = makeOrder({ id: 'o_old', code: 'SP1001', status: 'pending' });

function renderPage(url: string, rows: OrderListItem[] = [existing]) {
  const calls = mockOrdersApi({
    list: (requestUrl) =>
      page(rows, { page: Number(requestUrl.searchParams.get('page') ?? 1), total: 45 }),
  });
  startHistory(['/admin', url]);
  const view = renderWithStore(<OrdersPage />, { auth: authenticated() });
  const receive = (...events: Parameters<typeof eventsReceived>[0]) => {
    act(() => {
      view.store.dispatch(eventsReceived(events));
    });
  };
  return { ...view, calls, receive };
}

const rowOf = (code: string) => {
  const row = screen.getByText(code).closest('tr');
  if (!row) throw new Error(`Không thấy dòng ${code}`);
  return row;
};

/**
 * Banner tìm theo chữ (D-125: banner không còn là live region nên không có role `status`). Trả khối
 * Alert chứa chữ và nút "Xem".
 */
const banner = () =>
  screen.queryByText(/^Có \d+ đơn mới$/)?.closest<HTMLElement>('[data-show]') ?? null;

/** Phần tử live (chính nó hoặc tổ tiên) bao quanh `element`, nếu có. */
const LIVE = '[aria-live], [role="status"], [role="alert"], [role="log"]';
const liveContainer = (element: Element) => element.closest(LIVE);

const created = (code: string, overrides: Partial<OrderListItem> = {}) =>
  orderCreated(
    makeOrder({
      code,
      customerId: 'c_new',
      customerName: 'Lê Thị Mới',
      status: 'pending',
      ...overrides,
    }),
  );

describe('Orders: banner đơn mới', () => {
  it('ở trang 2 → bảng không đổi, banner "Có N đơn mới"; bấm Xem → về trang 1 không lọc (giữ cỡ trang), tải lại, banner mất', async () => {
    const user = userEvent.setup();
    const { calls, receive } = renderPage(
      '/admin/orders?page=2&pageSize=50&status=pending&sort=total:desc',
    );
    expect(await screen.findByText('SP1001')).toBeTruthy();

    receive(created('SP9001'), created('SP9002'));

    expect(screen.queryByText('SP9001')).toBeNull();
    const status = banner();
    expect(status && within(status).getByText('Có 2 đơn mới')).toBeTruthy();
    // Không là live region (D-125): đơn mới do live region của AdminShell báo, có giới hạn tần suất.
    expect(status && liveContainer(status)).toBeNull();
    expect(status && status.querySelector(LIVE)).toBeNull();
    expect(status && within(status).getByRole('button', { name: 'Xem' })).toBeTruthy();

    const before = calls.list.length;
    await user.click(screen.getByRole('button', { name: 'Xem' }));

    expect(historyState().current).toBe('/admin/orders?pageSize=50');
    expect(navigation.history.pushState).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(calls.list.length).toBeGreaterThan(before);
    });
    const query = calls.list.at(-1)?.searchParams;
    expect(query?.get('page')).toBeNull();
    expect(query?.get('status')).toBeNull();
    expect(query?.get('sort')).toBeNull();
    expect(query?.get('pageSize')).toBe('50');
    expect(banner()).toBeNull();
  });

  it('tự chuyển về trang 1 không lọc → banner mất', async () => {
    const user = userEvent.setup();
    const { receive } = renderPage('/admin/orders?page=2');
    expect(await screen.findByText('SP1001')).toBeTruthy();
    receive(created('SP9001'));
    expect(banner()).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Trang 1' }));

    expect(historyState().current).toBe('/admin/orders');
    expect(banner()).toBeNull();
  });

  it('trang 1 không lọc → không banner; đơn mới chèn đầu bảng, highlight 2 giây rồi bỏ', async () => {
    const { receive } = renderPage('/admin/orders');
    expect(await screen.findByText('SP1001')).toBeTruthy();

    // 2 giây là chính kịch bản (thời gian highlight), nên tua đồng hồ giả đúng mốc đó.
    enableRtlFakeTimers();
    receive(created('SP9001'));

    expect(banner()).toBeNull();
    const rows = document.querySelectorAll('.ant-table-tbody tr.ant-table-row');
    expect(rows[0]?.textContent).toContain('SP9001');
    expect(rowOf('SP9001').dataset.highlighted).toBe('true');
    expect(rowOf('SP1001').dataset.highlighted).toBeUndefined();
    expect(within(rowOf('SP9001')).getByText('Lê Thị Mới')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(HIGHLIGHT_MS - 1);
    });
    expect(rowOf('SP9001').dataset.highlighted).toBe('true');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(rowOf('SP9001').dataset.highlighted).toBeUndefined();
    disableRtlFakeTimers();
  });

  it('rời màn Orders → không còn bảng nào đang xem', async () => {
    const { store, unmount } = renderPage('/admin/orders?page=2');
    expect(await screen.findByText('SP1001')).toBeTruthy();
    expect(store.getState().newOrders.view).toMatchObject({ page: 2 });

    unmount();
    expect(store.getState().newOrders.view).toBeNull();
  });
});

describe('Orders: đơn đổi trạng thái qua realtime', () => {
  it('không còn khớp bộ lọc trạng thái → vẫn ở nguyên chỗ, làm mờ', async () => {
    const other = makeOrder({ id: 'o_2', code: 'SP1002', status: 'pending' });
    const { receive } = renderPage('/admin/orders?status=pending', [existing, other]);
    expect(await screen.findByText('SP1001')).toBeTruthy();

    receive(orderUpdated(toOrder({ ...existing, status: 'confirmed', version: 2 })));

    // Lần ghi cache được RTK gom (autoBatch) và báo cho UI ở khung hình kế tiếp: chờ kết quả.
    await waitFor(() => {
      expect(rowOf('SP1001').dataset.stale).toBe('true');
    });
    const rows = document.querySelectorAll('.ant-table-tbody tr.ant-table-row');
    expect(rows[0]).toBe(rowOf('SP1001'));
    expect(within(rowOf('SP1001')).getByText('Đã xác nhận')).toBeTruthy();
    expect(rowOf('SP1002').dataset.stale).toBeUndefined();
  });
});
