import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { inventoryLow, mockProductsApi } from '@/features/inventory/inventory.fixtures';
import { productsApi } from '@/features/inventory/productsApi';
import { createFakeClientFactory } from '@/socket/fakeRealtimeClient';
import { socketConnect } from '@/socket/socketActions';
import { historyState, startHistory } from '@/test/navigation';
import { authenticated, renderWithStore } from '@/test/render';

import { NotificationBell } from './NotificationBell';
import { chatNotification, lowNotification } from './notifications.fixtures';
import {
  notificationsReceived,
  selectNotifications,
  selectUnreadCount,
  type AppNotification,
} from './notificationsSlice';

function renderBell(seed: AppNotification[] = []) {
  const factory = createFakeClientFactory();
  const view = renderWithStore(<NotificationBell />, {
    auth: authenticated(),
    realtime: { createClient: factory.createClient },
  });
  view.store.dispatch(socketConnect());
  if (seed.length > 0) {
    act(() => {
      view.store.dispatch(notificationsReceived(seed));
    });
  }
  const [client] = factory.clients;
  if (!client) throw new Error('chưa có client');
  return { ...view, client };
}

const bell = () => screen.getByRole('button', { name: /^Thông báo,/ });
const list = () => screen.getByRole('list', { name: 'Danh sách thông báo' });

describe('Chuông thông báo', () => {
  it('(bắt buộc 3) inventory:low → chuông +1; click → sang Inventory tab Sắp hết, đánh dấu đã đọc', async () => {
    const user = userEvent.setup();
    startHistory(['/admin/orders']);
    mockProductsApi();
    const { store, client } = renderBell();
    await store.dispatch(productsApi.endpoints.getProducts.initiate({}));
    expect(bell().getAttribute('aria-label')).toBe('Thông báo, không có thông báo chưa đọc');

    act(() => {
      client.emitBatch([inventoryLow({ productId: 'p_ao', stock: 9, threshold: 10 })]);
    });
    await waitFor(() => {
      expect(bell().getAttribute('aria-label')).toBe('Thông báo, 1 chưa đọc');
    });
    expect(bell().querySelector('.ant-badge-count')?.textContent).toBe('1');

    await user.click(bell());
    const item = within(list()).getByRole('button', { name: /Sắp hết hàng: Áo thun cổ tròn/ });
    expect(item.textContent).toContain('Chưa đọc');
    expect(item.textContent).toContain('Còn 9, ngưỡng 10.');

    await user.click(item);

    expect(historyState().current).toBe('/admin/inventory?view=low');
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      '/admin/inventory?view=low',
    );
    expect(selectUnreadCount(store.getState())).toBe(0);
    expect(selectNotifications(store.getState())[0]?.read).toBe(true);
    expect(bell().getAttribute('aria-label')).toBe('Thông báo, không có thông báo chưa đọc');
    expect(bell().getAttribute('aria-expanded')).toBe('false');
  });

  it('mục chat → sang Inbox đúng khách; mục đã đọc không còn chữ "Chưa đọc"', async () => {
    const user = userEvent.setup();
    startHistory(['/admin']);
    renderBell([
      chatNotification('m_1', 'conv_1', 5_000, {
        title: 'Tin nhắn mới từ Nguyễn An',
        link: '/admin/inbox?customer=c_1',
        count: 3,
      }),
    ]);
    await user.click(bell());
    const item = within(list()).getByRole('button', { name: /Tin nhắn mới từ Nguyễn An/ });
    expect(item.textContent).toContain('(3 tin)');
    await user.click(item);
    expect(historyState().current).toBe('/admin/inbox?customer=c_1');

    await user.click(bell());
    expect(within(list()).getByRole('button').textContent).not.toContain('Chưa đọc');
  });

  it('"Đánh dấu tất cả đã đọc" (disable khi không còn chưa đọc); mới nhất ở đầu', async () => {
    const user = userEvent.setup();
    const { store } = renderBell([lowNotification(1), lowNotification(3), lowNotification(2)]);
    expect(bell().getAttribute('aria-label')).toBe('Thông báo, 3 chưa đọc');
    await user.click(bell());
    expect(
      within(list())
        .getAllByRole('button')
        .map((button) => button.textContent?.match(/Sản phẩm (\d+)/)?.[1]),
    ).toEqual(['3', '2', '1']);

    const markAll = screen.getByRole('button', { name: 'Đánh dấu tất cả đã đọc' });
    await user.click(markAll);
    expect(selectUnreadCount(store.getState())).toBe(0);
    expect(bell().getAttribute('aria-label')).toBe('Thông báo, không có thông báo chưa đọc');
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Đánh dấu tất cả đã đọc' }).disabled,
    ).toBe(true);
  });

  it('rỗng → "Chưa có thông báo"; Escape đóng và trả focus về nút chuông', async () => {
    const user = userEvent.setup();
    renderBell();
    await user.click(bell());
    expect(screen.getByText('Chưa có thông báo')).toBeTruthy();
    expect(bell().getAttribute('aria-expanded')).toBe('true');

    await user.keyboard('{Escape}');
    expect(bell().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(bell());
  });

  it('nội dung là text thuần (không render HTML)', async () => {
    const user = userEvent.setup();
    renderBell([chatNotification('m_9', 'conv_1', 0, { body: '<b>đậm</b>' })]);
    await user.click(bell());
    const item = within(list()).getByRole('button');
    expect(item.querySelector('b')).toBeNull();
    expect(item.textContent).toContain('<b>đậm</b>');
  });
});

/**
 * jsdom không tính layout: phần "vừa 375 px" kiểm ở mức hợp đồng CSS (như D-109). Bố cục thật được
 * thử trong trình duyệt ở 375 px.
 */
describe('NotificationBell.module.css', () => {
  const cssPath = fileURLToPath(import.meta.url).replace(
    /NotificationBell\.test\.tsx$/,
    'NotificationBell.module.css',
  );
  const css = readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const block = (selector: string) => {
    const start = css.indexOf(`${selector} {`);
    expect(start).toBeGreaterThanOrEqual(0);
    return css.slice(start, css.indexOf('}', start));
  };

  it('panel rộng theo màn hình (≤ 100vw − 24px), danh sách cuộn được', () => {
    expect(block('div.panel')).toMatch(/width:\s*min\(360px,\s*calc\(100vw - 24px\)\)/);
    expect(block('div.panel')).toMatch(/box-sizing:\s*border-box/);
    expect(block('ul.list')).toMatch(/max-height:\s*min\(60vh,\s*480px\)/);
    expect(block('ul.list')).toMatch(/overflow-y:\s*auto/);
  });

  it('không viết cứng màu (hex, rgb/rgba, hsl/hsla)', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i);
  });
});
