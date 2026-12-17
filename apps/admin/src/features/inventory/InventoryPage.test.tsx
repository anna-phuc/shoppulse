import type { SyncedEvent } from '@shoppulse/shared-types';
import { act, getDefaultNormalizer, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { Provider } from 'react-redux';
import { describe, expect, it } from 'vitest';

import { eventsReceived } from '@/socket/socketActions';
import { formatVnd } from '@/shared/formatVnd';
import { deferred } from '@/test/msw';
import { setLocation } from '@/test/navigation';
import { authenticated, renderWithStore } from '@/test/render';
import { ThemeProvider } from '@/theme/ThemeProvider';

import {
  inventoryLow,
  mockProductsApi,
  orderWithItems,
  type PatchHandler,
} from './inventory.fixtures';
import { InventoryPage } from './InventoryPage';
import { THRESHOLD_HINT } from './ThresholdCell';

function renderPage(search = '', patch?: PatchHandler) {
  const calls = mockProductsApi(patch ? { patch } : {});
  setLocation('/admin/inventory', search);
  const view = renderWithStore(<InventoryPage />, { auth: authenticated() });
  const receive = (...events: SyncedEvent[]) => {
    act(() => {
      view.store.dispatch(eventsReceived(events));
    });
  };
  return { ...view, calls, receive };
}

const rowOf = (name: string) => {
  const row = screen.getByText(name).closest('tr');
  if (!row) throw new Error(`Không thấy dòng ${name}`);
  return row;
};
const visibleNames = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.querySelectorAll('td')[1]?.textContent ?? '');
const thresholdButton = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^Sửa ngưỡng của ${name}, hiện`) });
const thresholdInput = (name: string) =>
  screen.getByRole('spinbutton', { name: `Ngưỡng mới của ${name}` });
const stockBar = (name: string) => within(rowOf(name)).getByRole('progressbar');

describe('Inventory: bảng', () => {
  it('hiện SKU, tên, giá VND, tồn kho (đỏ khi dưới ngưỡng) và Tag "Sắp hết"', async () => {
    renderPage();
    expect(await screen.findByText('Giày chạy bộ')).toBeTruthy();

    const low = rowOf('Giày chạy bộ');
    expect(within(low).getByText('GIAY-01')).toBeTruthy();
    expect(
      within(low).getByText(formatVnd(150_000), {
        normalizer: getDefaultNormalizer({ collapseWhitespace: false }),
      }),
    ).toBeTruthy();
    expect(within(low).getByText('Sắp hết')).toBeTruthy();
    expect(stockBar('Giày chạy bộ').getAttribute('aria-label')).toBe('Tồn kho 4, ngưỡng 10');
    expect(low.querySelector('.ant-progress-status-exception')).toBeTruthy();

    const edge = rowOf('Tất cổ ngắn');
    expect(within(edge).queryByText('Sắp hết')).toBeNull();
    expect(edge.querySelector('.ant-progress-status-exception')).toBeNull();
    expect(stockBar('Đồ tặng kèm').getAttribute('aria-label')).toBe(
      'Tồn kho 0, không theo dõi ngưỡng',
    );
  });

  it('order:created → stock giảm trên bảng; sản phẩm vượt ngưỡng chuyển sang "Sắp hết", không tải lại', async () => {
    const { calls, receive } = renderPage();
    expect(await screen.findByText('Áo thun cổ tròn')).toBeTruthy();

    receive(orderWithItems([['p_ao', 21]]), orderWithItems([['p_mu', 5]]));

    // Lần ghi cache được RTK gom (autoBatch) và báo cho UI ở khung hình kế tiếp: chờ kết quả.
    await waitFor(() => {
      expect(stockBar('Áo thun cổ tròn').getAttribute('aria-label')).toBe('Tồn kho 9, ngưỡng 10');
    });
    expect(stockBar('Mũ lưỡi trai').getAttribute('aria-label')).toBe('Tồn kho 75, ngưỡng 20');
    expect(within(rowOf('Áo thun cổ tròn')).getByText('Sắp hết')).toBeTruthy();
    expect(calls.list).toHaveLength(1);
  });
});

describe('Inventory: lọc', () => {
  it('(bắt buộc 4) "Sắp hết" chỉ còn sản phẩm stock < ngưỡng; URL có view=low, giữ tham số khác', async () => {
    const user = userEvent.setup();
    renderPage('?ref=overview');
    expect(await screen.findByText('Giày chạy bộ')).toBeTruthy();
    expect(visibleNames()).toHaveLength(5);

    await user.click(screen.getByText('Sắp hết (1)'));

    expect(visibleNames()).toEqual(['Giày chạy bộ']);
    expect(window.location.search).toBe('?ref=overview&view=low');

    await user.click(screen.getByText('Tất cả (5)'));
    expect(visibleNames()).toHaveLength(5);
    expect(window.location.search).toBe('?ref=overview');
  });

  it('vào thẳng ?view=low → tab Sắp hết; đơn mới đẩy sản phẩm xuống dưới ngưỡng → hiện ngay', async () => {
    const { receive } = renderPage('?view=low');
    expect(await screen.findByText('Giày chạy bộ')).toBeTruthy();
    expect(visibleNames()).toEqual(['Giày chạy bộ']);

    receive(orderWithItems([['p_edge', 1]]));

    await waitFor(() => {
      expect(visibleNames()).toEqual(['Giày chạy bộ', 'Tất cổ ngắn']);
    });
    expect(screen.getByText('Sắp hết (2)')).toBeTruthy();
  });

  it('?view lạ → Tất cả', async () => {
    renderPage('?view=abc');
    expect(await screen.findByText('Giày chạy bộ')).toBeTruthy();
    expect(visibleNames()).toHaveLength(5);
  });

  it('tìm theo tên không dấu hoặc SKU', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText('Giày chạy bộ')).toBeTruthy();

    await user.type(screen.getByRole('searchbox', { name: 'Tìm theo tên hoặc SKU' }), 'giay');
    expect(visibleNames()).toEqual(['Giày chạy bộ']);

    await user.clear(screen.getByRole('searchbox', { name: 'Tìm theo tên hoặc SKU' }));
    await user.type(screen.getByRole('searchbox', { name: 'Tìm theo tên hoặc SKU' }), 'mu-01');
    expect(visibleNames()).toEqual(['Mũ lưỡi trai']);
  });
});

describe('Inventory: sửa ngưỡng (bắt buộc 2)', () => {
  it('click → ô nhập có focus; Enter lưu (gửi PATCH), focus về lại nút', async () => {
    const user = userEvent.setup();
    const { calls } = renderPage();
    expect(await screen.findByText('Áo thun cổ tròn')).toBeTruthy();

    await user.click(thresholdButton('Áo thun cổ tròn'));
    const input = thresholdInput('Áo thun cổ tròn');
    expect(document.activeElement).toBe(input);
    await user.clear(input);
    await user.type(input, '35{Enter}');

    expect(calls.patch).toEqual([{ id: 'p_ao', body: { lowStockThreshold: 35 } }]);
    expect(document.activeElement).toBe(thresholdButton('Áo thun cổ tròn'));
    await waitFor(() => {
      expect(thresholdButton('Áo thun cổ tròn').textContent).toBe('35');
    });
    expect(within(rowOf('Áo thun cổ tròn')).getByText('Sắp hết')).toBeTruthy();
  });

  it('Esc huỷ: không gửi request, giữ giá trị cũ, focus về nút', async () => {
    const user = userEvent.setup();
    const { calls } = renderPage();
    expect(await screen.findByText('Áo thun cổ tròn')).toBeTruthy();

    await user.click(thresholdButton('Áo thun cổ tròn'));
    await user.clear(thresholdInput('Áo thun cổ tròn'));
    await user.type(thresholdInput('Áo thun cổ tròn'), '99{Escape}');

    expect(calls.patch).toEqual([]);
    expect(thresholdButton('Áo thun cổ tròn').textContent).toBe('10');
    expect(document.activeElement).toBe(thresholdButton('Áo thun cổ tròn'));
  });

  it.each(['1001', '-1', '2.5', ''])(
    'giá trị "%s" (ngoài 0–1000 hoặc không nguyên) → Enter không gửi, ô báo lỗi, không tự kẹp',
    async (typed) => {
      const user = userEvent.setup();
      const { calls } = renderPage();
      expect(await screen.findByText('Áo thun cổ tròn')).toBeTruthy();

      await user.click(thresholdButton('Áo thun cổ tròn'));
      const input = thresholdInput('Áo thun cổ tròn');
      await user.clear(input);
      if (typed) await user.type(input, typed);
      await user.keyboard('{Enter}');

      expect(calls.patch).toEqual([]);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(screen.getByText(THRESHOLD_HINT)).toBeTruthy();
      expect(document.activeElement).toBe(input);

      // Mất focus khi còn sai → huỷ, không lưu giá trị đã kẹp.
      await user.tab();
      expect(calls.patch).toEqual([]);
      expect(thresholdButton('Áo thun cổ tròn').textContent).toBe('10');
    },
  );

  it('0 và 1000 hợp lệ', async () => {
    const user = userEvent.setup();
    const { calls } = renderPage();
    expect(await screen.findByText('Áo thun cổ tròn')).toBeTruthy();

    await user.click(thresholdButton('Áo thun cổ tròn'));
    await user.clear(thresholdInput('Áo thun cổ tròn'));
    await user.type(thresholdInput('Áo thun cổ tròn'), '1000{Enter}');
    await waitFor(() => {
      expect(thresholdButton('Áo thun cổ tròn').textContent).toBe('1000');
    });
    await user.click(thresholdButton('Mũ lưỡi trai'));
    await user.clear(thresholdInput('Mũ lưỡi trai'));
    await user.type(thresholdInput('Mũ lưỡi trai'), '0{Enter}');

    expect(calls.patch.map((call) => call.body.lowStockThreshold)).toEqual([1000, 0]);
  });

  it('mất focus (Tab ra ngoài) → lưu', async () => {
    const user = userEvent.setup();
    const { calls } = renderPage();
    expect(await screen.findByText('Áo thun cổ tròn')).toBeTruthy();

    await user.click(thresholdButton('Áo thun cổ tròn'));
    await user.clear(thresholdInput('Áo thun cổ tròn'));
    await user.type(thresholdInput('Áo thun cổ tròn'), '12');
    await user.tab();

    expect(calls.patch).toEqual([{ id: 'p_ao', body: { lowStockThreshold: 12 } }]);
    await waitFor(() => {
      expect(thresholdButton('Áo thun cổ tròn').textContent).toBe('12');
    });
  });

  it('giữ nguyên giá trị rồi Enter → không gửi request', async () => {
    const user = userEvent.setup();
    const { calls } = renderPage();
    expect(await screen.findByText('Áo thun cổ tròn')).toBeTruthy();

    await user.click(thresholdButton('Áo thun cổ tròn'));
    await user.keyboard('{Enter}');

    expect(calls.patch).toEqual([]);
  });

  it('chỉ dùng bàn phím: Tab tới nút, Enter mở, gõ, Enter lưu', async () => {
    const user = userEvent.setup();
    const { calls } = renderPage();
    expect(await screen.findByText('Giày chạy bộ')).toBeTruthy();

    const target = thresholdButton('Giày chạy bộ');
    for (let i = 0; i < 20 && document.activeElement !== target; i++) await user.tab();
    expect(document.activeElement).toBe(target);

    await user.keyboard('{Enter}');
    const input = thresholdInput('Giày chạy bộ');
    expect(document.activeElement).toBe(input);
    await user.keyboard('{Control>}a{/Control}3{Enter}');

    expect(calls.patch).toEqual([{ id: 'p_low', body: { lowStockThreshold: 3 } }]);
    expect(document.activeElement).toBe(thresholdButton('Giày chạy bộ'));
    await waitFor(() => {
      expect(within(rowOf('Giày chạy bộ')).queryByText('Sắp hết')).toBeNull();
    });
  });
});

describe('Inventory: PATCH lỗi (bắt buộc 3)', () => {
  it('hiện giá trị lạc quan khi chờ; lỗi → khôi phục giá trị cũ và có thông báo', async () => {
    const user = userEvent.setup();
    const hold = deferred<Response>();
    renderPage('', () => hold.promise);
    expect(await screen.findByText('Áo thun cổ tròn')).toBeTruthy();

    await user.click(thresholdButton('Áo thun cổ tròn'));
    await user.clear(thresholdInput('Áo thun cổ tròn'));
    await user.type(thresholdInput('Áo thun cổ tròn'), '50{Enter}');

    await waitFor(() => {
      expect(thresholdButton('Áo thun cổ tròn').textContent).toBe('50');
    });
    expect(within(rowOf('Áo thun cổ tròn')).getByText('Sắp hết')).toBeTruthy();

    await act(async () => {
      hold.resolve(
        HttpResponse.json({ error: { code: 'INTERNAL', message: 'Lỗi máy chủ' } }, { status: 500 }),
      );
      await hold.promise;
    });

    expect(
      await screen.findByText(
        'Không lưu được ngưỡng của Áo thun cổ tròn: Lỗi máy chủ. Đã khôi phục giá trị cũ.',
      ),
    ).toBeTruthy();
    await waitFor(() => {
      expect(thresholdButton('Áo thun cổ tròn').textContent).toBe('10');
    });
    expect(within(rowOf('Áo thun cổ tròn')).queryByText('Sắp hết')).toBeNull();
  });
});

describe('Inventory: thông báo inventory:low', () => {
  it('đang ở trang → một thông báo có tên sản phẩm; nhiều sản phẩm trong một lô → một thông báo gộp', async () => {
    const { receive } = renderPage();
    expect(await screen.findByText('Áo thun cổ tròn')).toBeTruthy();

    receive(
      orderWithItems([['p_ao', 22]]),
      inventoryLow({ productId: 'p_ao', stock: 8, threshold: 10 }),
    );
    expect(await screen.findByText('Sắp hết hàng: Áo thun cổ tròn')).toBeTruthy();
    expect(screen.getByText('Còn 8, ngưỡng 10.')).toBeTruthy();

    receive(
      inventoryLow({ productId: 'p_edge', stock: 9, threshold: 10 }),
      inventoryLow({ productId: 'p_mu', stock: 19, threshold: 20 }),
    );
    expect(await screen.findByText('2 sản phẩm vừa xuống dưới ngưỡng')).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText('Sắp hết hàng: Áo thun cổ tròn')).toBeNull();
    });
  });

  it('rời trang (app vẫn mở) → không còn thông báo', async () => {
    const { receive, rerender, store } = renderPage();
    expect(await screen.findByText('Áo thun cổ tròn')).toBeTruthy();
    // Giữ Provider + ThemeProvider (có <App> của AntD), chỉ gỡ trang Inventory.
    rerender(
      <Provider store={store}>
        <ThemeProvider>
          <p>Trang khác</p>
        </ThemeProvider>
      </Provider>,
    );
    expect(screen.queryByText('Áo thun cổ tròn')).toBeNull();

    receive(inventoryLow({ productId: 'p_ao', stock: 8, threshold: 10 }));

    expect(screen.getByText('Trang khác')).toBeTruthy();
    expect(screen.queryByText(/Sắp hết hàng/)).toBeNull();
  });
});
