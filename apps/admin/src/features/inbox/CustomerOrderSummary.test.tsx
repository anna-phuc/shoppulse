import type { OrderListItem } from '@shoppulse/shared-types';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { makeOrder, mockOrdersApi, page } from '@/features/orders/orders.fixtures';
import { orderCreated } from '@/socket/realtimeEvents.fixtures';

import { makeConversation, makeMessage } from './inbox.fixtures';
import { setupInbox } from './inbox.test-utils';

const AN = makeConversation({ id: 'cv_an', customerId: 'c_an', customerName: 'Nguyễn Văn An' });

/** Server giả lọc theo `customerId` như `GET /orders` thật (D-111), mới nhất trước. */
function serveOrders(orders: OrderListItem[]) {
  return mockOrdersApi({
    list: (url) => {
      const customerId = url.searchParams.get('customerId');
      const items = orders
        .filter((order) => customerId === null || order.customerId === customerId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const pageSize = Number(url.searchParams.get('pageSize') ?? '20');
      return page(items.slice(0, pageSize), { pageSize, total: items.length });
    },
  });
}

function open(orders: OrderListItem[]) {
  const calls = serveOrders(orders);
  const view = setupInbox({
    conversations: [AN],
    histories: { cv_an: [makeMessage({ conversationId: 'cv_an', text: 'Đơn của mình sao rồi?' })] },
    url: '/admin/inbox?customer=c_an',
  });
  return { ...view, ordersCalls: calls };
}

const summary = () => screen.getByRole('complementary', { name: 'Tóm tắt đơn của khách' });

async function summaryShows(code: string) {
  await waitFor(() => {
    expect(within(summary()).getByText(code)).toBeTruthy();
  });
}

describe('Inbox: cột tóm tắt đơn (E17)', () => {
  it('khách có nhiều đơn → hiện đơn MỚI NHẤT của đúng khách đó; lọc ở server bằng customerId', async () => {
    const { ordersCalls } = open([
      makeOrder({ code: 'SP-AN-CU', customerId: 'c_an', createdAt: '2026-12-10T02:00:00.000Z' }),
      makeOrder({
        code: 'SP-AN-MOI',
        customerId: 'c_an',
        createdAt: '2026-12-16T02:00:00.000Z',
        total: 990_000,
        status: 'shipping',
      }),
      makeOrder({ code: 'SP-KHAC', customerId: 'c_khac', createdAt: '2026-12-17T02:00:00.000Z' }),
    ]);

    await summaryShows('SP-AN-MOI');
    expect(within(summary()).queryByText('SP-AN-CU')).toBeNull();
    expect(within(summary()).queryByText('SP-KHAC')).toBeNull();
    expect(within(summary()).getByText('Khách có 2 đơn.', { exact: false })).toBeTruthy();
    expect(
      within(summary()).getByRole('link', { name: 'Xem chi tiết đơn' }).getAttribute('href'),
    ).toMatch(/^\/admin\/orders\?order=o_\d+$/);

    const [request] = ordersCalls.list;
    expect(request?.searchParams.get('customerId')).toBe('c_an');
    expect(request?.searchParams.get('pageSize')).toBe('10');
    expect(ordersCalls.list).toHaveLength(1);
  });

  it('order:created của chính khách này → cột chuyển sang đơn mới, không tải lại', async () => {
    const { receive, ordersCalls } = open([
      makeOrder({ code: 'SP-AN-1', customerId: 'c_an', createdAt: '2026-12-16T02:00:00.000Z' }),
    ]);
    await summaryShows('SP-AN-1');

    receive(
      orderCreated(
        makeOrder({
          code: 'SP-AN-2',
          customerId: 'c_an',
          customerName: 'Nguyễn Văn An',
          createdAt: '2026-12-18T02:00:00.000Z',
        }),
      ),
    );

    await summaryShows('SP-AN-2');
    expect(within(summary()).queryByText('SP-AN-1')).toBeNull();
    expect(ordersCalls.list).toHaveLength(1);
  });

  it('order:created của khách KHÁC → cột giữ nguyên đơn cũ', async () => {
    const { receive, ordersCalls } = open([
      makeOrder({ code: 'SP-AN-1', customerId: 'c_an', createdAt: '2026-12-16T02:00:00.000Z' }),
    ]);
    await summaryShows('SP-AN-1');

    receive(
      orderCreated(
        makeOrder({
          code: 'SP-KHAC-2',
          customerId: 'c_khac',
          customerName: 'Lê Thị Khác',
          createdAt: '2026-12-18T02:00:00.000Z',
        }),
      ),
    );
    // Đợi một nhịp cập nhật UI (upsert/patch của RTK được gộp thông báo) rồi mới kết luận "không đổi".
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(undefined);
      });
    });

    expect(within(summary()).getByText('SP-AN-1')).toBeTruthy();
    expect(within(summary()).queryByText('SP-KHAC-2')).toBeNull();
    expect(ordersCalls.list).toHaveLength(1);
  });

  it('khách chưa có đơn → báo trống', async () => {
    open([]);
    expect(await within(summary()).findByText('Khách chưa có đơn nào')).toBeTruthy();
  });
});
