import type { OrderListItem } from '@shoppulse/shared-types';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { disableRtlFakeTimers, enableRtlFakeTimers } from '@/test/fakeTimers';
import { deferred } from '@/test/msw';
import {
  historyState,
  navigation,
  pauseUrlSync,
  resumeUrlSync,
  setLocation,
  startHistory,
} from '@/test/navigation';
import { authenticated, renderWithStore } from '@/test/render';

import { SEARCH_DEBOUNCE_MS } from './OrderFiltersBar';
import { detailOf, errorBody, makeOrder, mockOrdersApi, page } from './orders.fixtures';
import { OrdersPage } from './OrdersPage';

function renderPage(url: string, previous: string[] = ['/admin']) {
  startHistory([...previous, url]);
  return renderWithStore(<OrdersPage />, { auth: authenticated() });
}

const rowOf = (code: string) => {
  const row = screen.getByText(code).closest('tr');
  if (!row) throw new Error(`Không thấy dòng ${code}`);
  return row;
};

const drawer = () => screen.getByRole('dialog');

function drawerCloseButton() {
  const button = document.querySelector<HTMLButtonElement>('.ant-drawer-close');
  if (!button) throw new Error('Không thấy nút đóng Drawer');
  return button;
}

describe('Orders: bộ lọc trên URL', () => {
  it('(1) /admin/orders?status=pending&page=2 → request đúng query, UI hiện đúng bộ lọc', async () => {
    const calls = mockOrdersApi({
      list: () => page([makeOrder({ code: 'SP2001' })], { page: 2, total: 45 }),
    });
    renderPage('/admin/orders?status=pending&page=2');

    expect(await screen.findByText('SP2001')).toBeTruthy();
    expect(calls.list).toHaveLength(1);
    const query = calls.list[0]?.searchParams;
    expect(query?.get('status')).toBe('pending');
    expect(query?.get('page')).toBe('2');

    const statusFilter = screen.getByRole('combobox', { name: 'Lọc theo trạng thái' });
    const select = statusFilter.closest('.ant-select');
    expect(select && within(select as HTMLElement).getByText('Chờ xác nhận')).toBeTruthy();
    expect(document.querySelector('.ant-pagination-item-active')?.getAttribute('title')).toBe('2');
  });

  it('(2) chọn trạng thái → URL đổi bằng replace, về trang 1', async () => {
    const calls = mockOrdersApi({ list: () => page([makeOrder()], { total: 80 }) });
    const user = userEvent.setup();
    renderPage('/admin/orders?page=3&q=nguyen');
    await waitFor(() => {
      expect(calls.list).toHaveLength(1);
    });

    await user.click(screen.getByRole('combobox', { name: 'Lọc theo trạng thái' }));
    await user.click(await screen.findByTitle('Đang giao'));

    expect(navigation.history.replaceState).toHaveBeenLastCalledWith(
      '/admin/orders?status=shipping&q=nguyen',
    );
    expect(navigation.history.pushState).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(calls.list.at(-1)?.searchParams.get('status')).toBe('shipping');
    });
    expect(calls.list.at(-1)?.searchParams.get('page')).toBeNull();
  });

  it('chọn 2 trạng thái liên tiếp khi useSearchParams chưa kịp đổi → cộng dồn, không đè', async () => {
    const calls = mockOrdersApi({ list: () => page([makeOrder()]) });
    const user = userEvent.setup();
    setLocation('/admin/orders', '?q=nguyen');
    renderWithStore(<OrdersPage />, { auth: authenticated() });
    await waitFor(() => {
      expect(calls.list).toHaveLength(1);
    });
    // Next cập nhật useSearchParams trong một Transition: giữ hook ở URL cũ suốt hai lần chọn.
    pauseUrlSync();

    await user.click(screen.getByRole('combobox', { name: 'Lọc theo trạng thái' }));
    await user.click(await screen.findByTitle('Chờ xác nhận'));
    await user.click(screen.getByTitle('Đã xác nhận'));

    expect(navigation.history.replaceState).toHaveBeenLastCalledWith(
      '/admin/orders?status=pending%2Cconfirmed&q=nguyen',
    );
    act(() => {
      resumeUrlSync();
    });
    await waitFor(() => {
      expect(calls.list.at(-1)?.searchParams.get('status')).toBe('pending,confirmed');
    });
  });

  it('URL đã bắt kịp rồi Back về đúng URL cũ → hiện theo URL, không bị giá trị đang chờ đè', async () => {
    const calls = mockOrdersApi({ list: () => page([makeOrder()]) });
    const user = userEvent.setup();
    renderPage('/admin/orders?status=pending', ['/admin/orders?status=pending']);
    await waitFor(() => {
      expect(calls.list).toHaveLength(1);
    });

    await user.click(screen.getByRole('combobox', { name: 'Lọc theo trạng thái' }));
    await user.click(await screen.findByTitle('Đang giao'));
    expect(historyState().current).toBe('/admin/orders?status=pending%2Cshipping');

    act(() => {
      navigation.router.back();
    });
    expect(historyState().current).toBe('/admin/orders?status=pending');
    // Trang `status=pending` đã có trong cache RTK Query nên không có request mới; kiểm tra trên UI.
    const select = screen
      .getByRole('combobox', { name: 'Lọc theo trạng thái' })
      .closest('.ant-select');
    await waitFor(() => {
      expect(select?.textContent).not.toContain('Đang giao');
    });
    expect(select?.textContent).toContain('Chờ xác nhận');
  });

  it('bỏ một trạng thái (đóng tag) và xoá hết trạng thái', async () => {
    const calls = mockOrdersApi({ list: () => page([makeOrder()]) });
    const user = userEvent.setup();
    renderPage('/admin/orders?status=pending%2Cshipping');
    await waitFor(() => {
      expect(calls.list).toHaveLength(1);
    });
    const select = screen
      .getByRole('combobox', { name: 'Lọc theo trạng thái' })
      .closest('.ant-select') as HTMLElement;

    const pendingTag = within(select).getByText('Chờ xác nhận').closest('.ant-tag') as HTMLElement;
    await user.click(pendingTag.querySelector('.ant-tag-close-icon') as HTMLElement);
    expect(navigation.history.replaceState).toHaveBeenLastCalledWith(
      '/admin/orders?status=shipping',
    );

    await user.click(select.querySelector('.ant-select-clear') as HTMLElement);
    expect(navigation.history.replaceState).toHaveBeenLastCalledWith('/admin/orders');
  });

  it('đổi trạng thái rồi chuyển trang ngay khi useSearchParams chưa kịp đổi → giữ trạng thái', async () => {
    const calls = mockOrdersApi({ list: () => page([makeOrder()], { total: 45 }) });
    const user = userEvent.setup();
    renderPage('/admin/orders');
    await waitFor(() => {
      expect(calls.list).toHaveLength(1);
    });
    pauseUrlSync();

    await user.click(screen.getByRole('combobox', { name: 'Lọc theo trạng thái' }));
    await user.click(await screen.findByTitle('Đang giao'));
    await user.click(screen.getByRole('button', { name: 'Trang 2' }));

    expect(navigation.history.replaceState).toHaveBeenLastCalledWith(
      '/admin/orders?page=2&status=shipping',
    );
  });

  it('đổi bộ lọc khi Drawer đang mở giữ ?order=; Xoá lọc giữ sắp xếp và Drawer', async () => {
    const order = makeOrder({ id: 'o_1', code: 'SP0001' });
    mockOrdersApi({ list: () => page([order]), detail: () => detailOf(order) });
    const user = userEvent.setup();
    renderPage('/admin/orders?sort=total%3Aasc&order=o_1');
    await within(await screen.findByRole('dialog')).findByText('Đơn SP0001');

    await user.click(screen.getByRole('combobox', { name: 'Lọc theo trạng thái' }));
    await user.click(await screen.findByTitle('Đang giao'));
    expect(navigation.history.replaceState).toHaveBeenLastCalledWith(
      '/admin/orders?status=shipping&sort=total%3Aasc&order=o_1',
    );

    await user.click(screen.getAllByRole('button', { name: 'Xoá lọc' })[0] as HTMLElement);
    expect(navigation.history.replaceState).toHaveBeenLastCalledWith(
      '/admin/orders?sort=total%3Aasc&order=o_1',
    );
    expect(navigation.history.pushState).not.toHaveBeenCalled();
  });

  it('(3) gõ 5 ký tự nhanh → chỉ 1 request sau 300ms, không có lệnh push nào', async () => {
    const calls = mockOrdersApi({ list: () => page([makeOrder()]) });
    renderPage('/admin/orders');
    await waitFor(() => {
      expect(calls.list).toHaveLength(1);
    });

    // Đồng hồ giả không tự chạy: thời gian chỉ trôi khi test (và user-event) tua.
    enableRtlFakeTimers();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.type(screen.getByRole('searchbox', { name: 'Tìm mã đơn hoặc tên khách' }), 'nguye');

    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1);
    });
    expect(navigation.history.replaceState).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(navigation.history.replaceState).toHaveBeenCalledTimes(1);
    expect(navigation.history.replaceState).toHaveBeenCalledWith('/admin/orders?q=nguye');
    expect(navigation.history.pushState).not.toHaveBeenCalled();

    disableRtlFakeTimers();
    await waitFor(() => {
      expect(calls.list).toHaveLength(2);
    });
    expect(calls.list[1]?.searchParams.get('q')).toBe('nguye');
    // Lịch sử chỉ thay mục hiện tại: Back về trang trước đó, không lùi qua từng ký tự.
    expect(historyState().entries).toEqual(['/admin', '/admin/orders?q=nguye']);
  });

  it('(7) ?page=abc&pageSize=9999 → dùng mặc định, không crash', async () => {
    const calls = mockOrdersApi({ list: () => page([makeOrder({ code: 'SP3001' })]) });
    renderPage('/admin/orders?page=abc&pageSize=9999');

    expect(await screen.findByText('SP3001')).toBeTruthy();
    const query = calls.list[0]?.searchParams;
    expect(query?.get('page')).toBeNull();
    expect(query?.get('pageSize')).toBeNull();
    expect(document.querySelector('.ant-pagination-item-active')?.getAttribute('title')).toBe('1');
  });
});

describe('Orders: bảng giữ dữ liệu cũ khi tải', () => {
  it('lần tải đầu: chưa có dữ liệu thì không hiện "chưa có đơn", tải xong mới hiện', async () => {
    const first = deferred();
    mockOrdersApi({
      list: async () => {
        await first.promise;
        return page([]);
      },
    });
    renderPage('/admin/orders');

    await waitFor(() => {
      expect(document.querySelector('.ant-spin-spinning')).not.toBeNull();
    });
    expect(screen.queryByText('Chưa có đơn hàng nào.')).toBeNull();

    first.resolve();
    expect(await screen.findByText('Chưa có đơn hàng nào.')).toBeTruthy();
  });

  it('chuyển trang: dòng cũ vẫn hiện trong lúc tải trang mới, không nháy trống', async () => {
    const page2 = deferred();
    const calls = mockOrdersApi({
      list: async (url) => {
        if (url.searchParams.get('page') === '2') {
          await page2.promise;
          return page([makeOrder({ code: 'SP0021' })], { page: 2, total: 25 });
        }
        return page([makeOrder({ code: 'SP0001' })], { total: 25 });
      },
    });
    const user = userEvent.setup();
    renderPage('/admin/orders');
    expect(await screen.findByText('SP0001')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Trang 2' }));
    await waitFor(() => {
      expect(calls.list).toHaveLength(2);
    });
    expect(screen.getByText('SP0001')).toBeTruthy();
    expect(screen.queryByText('Chưa có đơn hàng nào.')).toBeNull();
    expect(document.querySelector('.ant-spin-spinning')).not.toBeNull();

    page2.resolve();
    expect(await screen.findByText('SP0021')).toBeTruthy();
    expect(screen.queryByText('SP0001')).toBeNull();
  });

  it('đổi sang bộ lọc không có kết quả: lúc tải không chớp "không có đơn", tải xong mới hiện', async () => {
    const empty = deferred();
    const calls = mockOrdersApi({
      list: async (url) => {
        if (url.searchParams.get('q') === 'khong-co') {
          await empty.promise;
          return page([]);
        }
        return page([makeOrder({ code: 'SP0001' })]);
      },
    });
    const user = userEvent.setup();
    renderPage('/admin/orders');
    expect(await screen.findByText('SP0001')).toBeTruthy();

    await user.type(
      screen.getByRole('searchbox', { name: 'Tìm mã đơn hoặc tên khách' }),
      'khong-co{Enter}',
    );
    await waitFor(() => {
      expect(calls.list).toHaveLength(2);
    });
    expect(screen.queryByText(/Không có đơn nào khớp bộ lọc/)).toBeNull();
    expect(screen.getByText('SP0001')).toBeTruthy();

    empty.resolve();
    expect(await screen.findByText(/Không có đơn nào khớp bộ lọc/)).toBeTruthy();
    expect(screen.queryByText('SP0001')).toBeNull();

    await user.click(screen.getAllByRole('button', { name: 'Xoá lọc' }).at(-1) as HTMLElement);
    expect(navigation.history.replaceState).toHaveBeenLastCalledWith('/admin/orders');
  });
});

describe('Orders: Drawer chi tiết', () => {
  it('mở trong app bằng push; bấm X → back; bấm Back tiếp không quay lại URL có ?order=', async () => {
    const order = makeOrder({ id: 'o_9', code: 'SP0009' });
    mockOrdersApi({ list: () => page([order]), detail: () => detailOf(order) });
    const user = userEvent.setup();
    renderPage('/admin/orders?status=pending');

    await user.click(await screen.findByText('SP0009'));
    expect(navigation.history.pushState).toHaveBeenCalledWith(
      '/admin/orders?status=pending&order=o_9',
    );
    expect(await within(drawer()).findByText('an@example.com')).toBeTruthy();

    await user.click(drawerCloseButton());
    expect(navigation.router.back).toHaveBeenCalledTimes(1);
    expect(navigation.history.replaceState).not.toHaveBeenCalled();
    expect(historyState().current).toBe('/admin/orders?status=pending');

    // Back của trình duyệt: về trang trước danh sách, không mở lại Drawer.
    act(() => {
      navigation.router.back();
    });
    expect(historyState().current).toBe('/admin');
  });

  it('vào thẳng bằng link có ?order= → mở đúng Drawer; bấm X → replace bỏ ?order=', async () => {
    const order = makeOrder({ id: 'o_7', code: 'SP0007', status: 'confirmed' });
    const calls = mockOrdersApi({ list: () => page([order]), detail: () => detailOf(order) });
    const user = userEvent.setup();
    renderPage('/admin/orders?q=nguyen&order=o_7', []);

    expect(await within(drawer()).findByText('Đơn SP0007')).toBeTruthy();
    expect(calls.detail).toEqual(['o_7']);
    expect(calls.list[0]?.searchParams.get('q')).toBe('nguyen');

    await user.click(drawerCloseButton());
    expect(navigation.router.back).not.toHaveBeenCalled();
    expect(navigation.history.replaceState).toHaveBeenCalledWith('/admin/orders?q=nguyen');
    expect(historyState().entries).toEqual(['/admin/orders?q=nguyen']);
  });

  it('Drawer đang mở, chọn đơn khác → đổi tại chỗ bằng replaceState, không thêm mục lịch sử', async () => {
    const first = makeOrder({ id: 'o_1', code: 'SP0001' });
    const second = makeOrder({ id: 'o_2', code: 'SP0002' });
    const calls = mockOrdersApi({
      list: () => page([first, second]),
      detail: (id) => detailOf(id === 'o_2' ? second : first),
    });
    const user = userEvent.setup();
    renderPage('/admin/orders?order=o_1', ['/admin']);
    await within(await screen.findByRole('dialog')).findByText('Đơn SP0001');

    await user.click(screen.getByText('SP0002'));
    expect(navigation.history.replaceState).toHaveBeenLastCalledWith('/admin/orders?order=o_2');
    expect(navigation.history.pushState).not.toHaveBeenCalled();
    expect(historyState().entries).toEqual(['/admin', '/admin/orders?order=o_2']);
    expect(await within(drawer()).findByText('Đơn SP0002')).toBeTruthy();
    expect(calls.detail).toEqual(['o_1', 'o_2']);
  });

  it('(4) đơn confirmed chỉ có nút "Đóng gói" và "Huỷ"; có link chat với khách', async () => {
    const order = makeOrder({ id: 'o_4', code: 'SP0004', status: 'confirmed' });
    mockOrdersApi({ list: () => page([order]), detail: () => detailOf(order) });
    renderPage('/admin/orders?order=o_4');

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('button', { name: 'Đóng gói' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Huỷ' })).toBeTruthy();
    for (const name of ['Xác nhận', 'Giao hàng', 'Hoàn tất']) {
      expect(within(dialog).queryByRole('button', { name })).toBeNull();
    }
    expect(
      within(dialog)
        .getByRole('link', { name: /Chat với khách/ })
        .getAttribute('href'),
    ).toBe('/admin/inbox?customer=c_1');
  });

  it('đổi trạng thái thành công → Drawer và dòng trong bảng cập nhật', async () => {
    const order = makeOrder({ id: 'o_5', code: 'SP0005', status: 'confirmed', version: 2 });
    // "Server" giữ trạng thái: danh sách tải lại sau khi đổi sẽ thấy bản mới.
    let current: OrderListItem = order;
    const calls = mockOrdersApi({
      list: () => page([current]),
      detail: () => detailOf(current),
      patch: (_id, body) => {
        current = { ...current, status: body.to, version: current.version + 1 };
        const { customerName: _name, ...saved } = current;
        return HttpResponse.json(saved);
      },
    });
    const user = userEvent.setup();
    renderPage('/admin/orders?order=o_5');

    await user.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Đóng gói' }),
    );
    expect(calls.patch).toEqual([{ id: 'o_5', to: 'packing', version: 2 }]);
    await waitFor(() => {
      expect(within(rowOf('SP0005')).getByText('Đang đóng gói')).toBeTruthy();
    });
    expect(within(drawer()).getByRole('button', { name: 'Giao hàng' })).toBeTruthy();
    // PATCH chỉ trả `Order`; Drawer vẫn giữ thông tin khách, không cần gọi lại GET /orders/:id.
    expect(within(drawer()).getByText('an@example.com')).toBeTruthy();
    expect(calls.detail).toEqual(['o_5']);
  });

  it('(5) PATCH trả 409 (socket chưa kết nối → REST) → cảnh báo có mã đơn, ghi đơn trong details, không tải lại', async () => {
    const order = makeOrder({ id: 'o_6', code: 'SP0006', status: 'pending', version: 1 });
    const fresh: OrderListItem = { ...order, status: 'cancelled', version: 2 };
    const calls = mockOrdersApi({
      list: () => page([order]),
      detail: () => detailOf(order),
      patch: () =>
        HttpResponse.json(
          {
            error: {
              code: 'CONFLICT',
              message: 'Đơn đã được cập nhật bởi người khác',
              details: { current: detailOf(fresh) },
            },
          },
          { status: 409 },
        ),
    });
    const user = userEvent.setup();
    renderPage('/admin/orders?order=o_6');

    await user.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Xác nhận' }),
    );

    expect(
      await screen.findByText(
        'Đơn SP0006 vừa được cập nhật bởi người khác. Đã tải trạng thái mới nhất.',
      ),
    ).toBeTruthy();
    await waitFor(() => {
      expect(within(rowOf('SP0006')).getByText('Đã huỷ')).toBeTruthy();
    });
    expect(within(drawer()).getByText('Đã huỷ', { selector: '.ant-tag' })).toBeTruthy();
    expect(within(drawer()).queryByRole('button', { name: 'Xác nhận' })).toBeNull();
    expect(calls.patch).toEqual([{ id: 'o_6', to: 'confirmed', version: 1 }]);
    expect(calls.detail).toEqual(['o_6']);
    expect(calls.list).toHaveLength(1);
  });

  it('409 không kèm details → tải lại riêng đơn đó, không tải lại cả bảng', async () => {
    const order = makeOrder({ id: 'o_7', code: 'SP0007', status: 'pending', version: 1 });
    const fresh: OrderListItem = { ...order, status: 'cancelled', version: 2 };
    let detailVersion = 0;
    const calls = mockOrdersApi({
      list: () => page([order]),
      detail: () => {
        detailVersion += 1;
        return detailOf(detailVersion === 1 ? order : fresh);
      },
      patch: () => errorBody('CONFLICT', 'Đơn đã được cập nhật bởi người khác', 409),
    });
    const user = userEvent.setup();
    renderPage('/admin/orders?order=o_7');

    await user.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Xác nhận' }),
    );

    expect(
      await screen.findByText(
        'Đơn SP0007 vừa được cập nhật bởi người khác. Đã tải trạng thái mới nhất.',
      ),
    ).toBeTruthy();
    await waitFor(() => {
      expect(calls.detail).toEqual(['o_7', 'o_7']);
    });
    await waitFor(() => {
      expect(within(rowOf('SP0007')).getByText('Đã huỷ')).toBeTruthy();
    });
    expect(within(drawer()).queryByRole('button', { name: 'Xác nhận' })).toBeNull();
    expect(calls.list).toHaveLength(1);
  });

  it('PATCH trả 422 → báo lỗi bằng thông điệp của server', async () => {
    const order = makeOrder({ id: 'o_8', code: 'SP0008', status: 'pending' });
    mockOrdersApi({
      list: () => page([order]),
      detail: () => detailOf(order),
      patch: () =>
        errorBody('INVALID_TRANSITION', 'Không thể chuyển từ pending sang confirmed', 422),
    });
    const user = userEvent.setup();
    renderPage('/admin/orders?order=o_8');

    await user.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Xác nhận' }),
    );
    expect(await screen.findByText('Không thể chuyển từ pending sang confirmed')).toBeTruthy();
  });

  it('huỷ phải qua Popconfirm', async () => {
    const order = makeOrder({ id: 'o_10', code: 'SP0010', status: 'pending' });
    const calls = mockOrdersApi({
      list: () => page([order]),
      detail: () => detailOf(order),
      patch: (_id, body) => HttpResponse.json({ ...detailOf(order), status: body.to, version: 2 }),
    });
    const user = userEvent.setup();
    renderPage('/admin/orders?order=o_10');

    await user.click(
      await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Huỷ' }),
    );
    expect(calls.patch).toHaveLength(0);
    await user.click(await screen.findByRole('button', { name: 'Huỷ đơn' }));
    await waitFor(() => {
      expect(calls.patch).toEqual([{ id: 'o_10', to: 'cancelled', version: 1 }]);
    });
  });

  it('đơn đã huỷ: 2 bước, bước "Đã huỷ" hiện updatedAt, không còn nút đổi trạng thái', async () => {
    const order = makeOrder({
      id: 'o_11',
      code: 'SP0011',
      status: 'cancelled',
      version: 4,
      createdAt: '2026-12-15T01:00:00.000Z',
      updatedAt: '2026-12-15T03:30:00.000Z',
    });
    mockOrdersApi({ list: () => page([order]), detail: () => detailOf(order) });
    renderPage('/admin/orders?order=o_11');

    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Đơn SP0011');
    const steps = dialog.querySelectorAll('.ant-steps-item');
    expect(steps).toHaveLength(2);
    expect(steps[0]?.textContent).toContain('Chờ xác nhận');
    expect(steps[0]?.textContent).toContain('08:00:00 15/12/2026');
    expect(steps[1]?.textContent).toContain('Đã huỷ');
    expect(steps[1]?.textContent).toContain('10:30:00 15/12/2026');
    expect(steps[1]?.className).toContain('ant-steps-item-error');
    for (const name of ['Xác nhận', 'Đóng gói', 'Huỷ']) {
      expect(within(dialog).queryByRole('button', { name })).toBeNull();
    }
  });

  it('đơn không tồn tại → Result 404', async () => {
    mockOrdersApi({ list: () => page([makeOrder()]) });
    renderPage('/admin/orders?order=khong-co');
    expect(
      await within(await screen.findByRole('dialog')).findByText('Không tìm thấy đơn hàng'),
    ).toBeTruthy();
  });
});

describe('Orders: xác nhận hàng loạt', () => {
  it('(6) bulk 2 thành công + 1 lỗi → thông báo đúng số lượng, chỉ gửi đơn pending', async () => {
    const a = makeOrder({ id: 'o_a', code: 'SPA', status: 'pending' });
    const b = makeOrder({ id: 'o_b', code: 'SPB', status: 'pending', version: 3 });
    const c = makeOrder({ id: 'o_c', code: 'SPC', status: 'pending' });
    const d = makeOrder({ id: 'o_d', code: 'SPD', status: 'shipping' });
    const calls = mockOrdersApi({
      list: () => page([a, b, c, d]),
      bulk: () => ({
        results: [
          {
            id: 'o_a',
            ok: true,
            order: { ...detailOf(a), customer: undefined, status: 'confirmed', version: 2 },
          },
          {
            id: 'o_b',
            ok: false,
            error: {
              code: 'CONFLICT',
              message: 'Đơn đã được cập nhật bởi người khác',
              // Như server thật (D-023): CONFLICT luôn kèm đơn hiện tại.
              details: { current: { ...detailOf(b), customer: undefined, version: 4 } },
            },
          },
          {
            id: 'o_c',
            ok: true,
            order: { ...detailOf(c), customer: undefined, status: 'confirmed', version: 2 },
          },
        ],
      }),
    });
    const user = userEvent.setup();
    renderPage('/admin/orders');
    await screen.findByText('SPA');

    for (const code of ['SPA', 'SPB', 'SPC', 'SPD']) {
      await user.click(within(rowOf(code)).getByRole('checkbox'));
    }
    expect(navigation.history.pushState).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Xác nhận 3 đơn' }));

    expect(await screen.findByText('Đã xác nhận 2 đơn, 1 đơn lỗi')).toBeTruthy();
    expect(screen.getByText(/SPB: Đơn đã được cập nhật bởi người khác/)).toBeTruthy();
    expect(calls.bulk).toEqual([
      {
        to: 'confirmed',
        items: [
          { id: 'o_a', version: 1 },
          { id: 'o_b', version: 3 },
          { id: 'o_c', version: 1 },
        ],
      },
    ]);
    expect(screen.queryByRole('button', { name: /Xác nhận \d+ đơn/ })).toBeNull();
  });

  it('đổi trang thì bỏ chọn: quay lại trang cũ không còn đơn đã chọn', async () => {
    const first = makeOrder({ id: 'o_p1', code: 'SP0001' });
    mockOrdersApi({
      list: (url) =>
        url.searchParams.get('page') === '2'
          ? page([makeOrder({ code: 'SP0021' })], { page: 2, total: 25 })
          : page([first], { total: 25 }),
    });
    const user = userEvent.setup();
    renderPage('/admin/orders');
    await screen.findByText('SP0001');
    await user.click(within(rowOf('SP0001')).getByRole('checkbox'));
    expect(screen.getByRole('button', { name: 'Xác nhận 1 đơn' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Trang 2' }));
    await screen.findByText('SP0021');
    expect(screen.queryByRole('button', { name: /Xác nhận \d+ đơn/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Trang 1' }));
    await screen.findByText('SP0001');
    expect(within(rowOf('SP0001')).getByRole<HTMLInputElement>('checkbox').checked).toBe(false);
    expect(screen.queryByRole('button', { name: /Xác nhận \d+ đơn/ })).toBeNull();
  });
});
